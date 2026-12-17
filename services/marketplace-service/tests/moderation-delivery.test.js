import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import express from 'express';

const database = 'mcq_moderation_delivery_' + randomUUID().replaceAll('-', '');
Object.assign(process.env, { NODE_ENV:'test',PORT:'5010',MONGO_URI:`mongodb://127.0.0.1:27017/${database}`,
  CLIENT_URL:'http://localhost:5173',JWT_SECRET:'marketplace-moderation-delivery-test-secret-32-bytes',
  MAX_FILE_SIZE_GUEST:'20480',MAX_FILE_SIZE_AUTH:'52428800',MAX_IMPORT_ROWS:'10000',CACHE_DEFAULT_TTL_MS:'30000',ANALYTICS_INGEST_KEY:'' });
process.env.MARKETPLACE_NOTIFICATION_SIGNING_KEY='independent-marketplace-notification-test-signing-key';
const {createModerationReceipt,flushModerationReceipts}=await import('../dist/services/moderation-delivery.service.js');
const {createCommerceReceipts,flushCommerceReceipts}=await import('../dist/services/commerce-delivery.service.js');
const {default:Orders}=await import('../dist/models/MarketplaceOrder.model.js');
const {OutboxEvent,publishOutboxEvent,processOutboxQueue}=await import('../dist/services/outbox.service.js');
const {default:Listings}=await import('../dist/models/MarketplaceListing.model.js');
const {default:Revisions}=await import('../dist/models/MarketplaceListingRevision.model.js');
const {createSocialServiceApp}=await import('../../../packages/social-core/src/serviceApp.js');
const {receiveMarketplaceNotification}=await import('../../../packages/social-core/src/controllers/marketplaceNotifications.controller.js');
const {default:Notification}=await import('../../../packages/social-core/src/models/Notification.model.js');
const coreRequire=createRequire(new URL('../../../packages/social-core/package.json',import.meta.url));
const coreMongoose=coreRequire('mongoose');

test('Marketplace notification delivery recovers storage failures and lost acknowledgments without duplicate notifications',async t=>{
  await mongoose.connect(process.env.MONGO_URI,{serverSelectionTimeoutMS:2500});
  await coreMongoose.connect(process.env.MONGO_URI,{serverSelectionTimeoutMS:2500});
  assert.equal(mongoose.connection.name,database);
  assert.match(database,/^mcq_moderation_delivery_[a-f0-9]{32}$/);
  t.after(async()=>{await mongoose.connection.db.dropDatabase();await Promise.all([mongoose.disconnect(),coreMongoose.disconnect()]);});
  await Promise.all([OutboxEvent.init(),Notification.init(),Orders.init()]);
  const receiptIndex=(await Orders.collection.indexes()).find(index=>index.key['pendingCommerceEvents.eventId']===1);
  assert.equal(receiptIndex?.sparse,true,'the periodic receipt poll excludes orders without pending events from its sparse index');
  const actor=new mongoose.Types.ObjectId(),recipient=new mongoose.Types.ObjectId(),listingId=new mongoose.Types.ObjectId();
  await mongoose.connection.db.collection('users').insertOne({_id:recipient,name:'Creator',isDeleted:false});
  const receipt=createModerationReceipt({recipientId:String(recipient),actorId:String(actor),subjectId:String(listingId),subjectType:'listing',
    title:'Moderation test',decision:'approved',notes:'Reviewed private evidence',revisionNumber:1});
  await Listings.collection.insertOne({_id:listingId,title:'Moderation test',status:'published',pendingModerationEvents:[receipt]});
  await Revisions.collection.insertOne({listingId,revisionNumber:1,snapshot:{title:'Moderation test',price:0,currency:'USD'},reviewStatus:'pending'});
  const original=OutboxEvent.findOneAndUpdate;
  OutboxEvent.findOneAndUpdate=()=>{throw new Error('Injected queue outage');};
  try { assert.equal(await flushModerationReceipts(),0); }
  finally { OutboxEvent.findOneAndUpdate=original; }
  assert.equal((await Listings.collection.findOne({_id:listingId})).pendingModerationEvents.length,1);
  assert.equal(await OutboxEvent.countDocuments({}),0);
  assert.equal(await flushModerationReceipts(),1);
  assert.equal(await flushModerationReceipts(),0);
  assert.equal((await Listings.collection.findOne({_id:listingId})).pendingModerationEvents.length,0);
  assert.equal((await Revisions.collection.findOne({listingId,revisionNumber:1})).reviewStatus,'approved');
  assert.equal(await mongoose.connection.db.collection('marketplaceauditlogs').countDocuments({listingId}),1);
  const queued=await OutboxEvent.findOne({eventId:receipt.eventId});
  assert.ok(queued);
  let mode='bad_ack';
  const internal=express.Router();
  internal.post('/marketplace-events',(req,res,next)=>{
    if(mode==='bad_ack') return res.json({success:false});
    if(mode==='lost_ack') {const send=res.json.bind(res);res.json=body=>{if(body.success===true){res.destroy();return res;}return send(body);};}
    next();
  },receiveMarketplaceNotification);
  const app=createSocialServiceApp('notification-test',express.Router(),internal);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  process.env.SOCIAL_FEED_SERVICE_URL=`http://127.0.0.1:${server.address().port}`;
  const signed=(body,options={})=>jwt.sign({scope:'marketplace-notifications',requestHash:createHash('sha256').update(JSON.stringify(body)).digest('hex')},process.env.MARKETPLACE_NOTIFICATION_SIGNING_KEY,
    {algorithm:'HS256',issuer:'quizfocus-marketplace-service',audience:'quizfocus-social-events',expiresIn:'30s',...options});
  const send=async(body,token)=>{const response=await fetch(process.env.SOCIAL_FEED_SERVICE_URL+'/internal/marketplace-events',{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)});await response.text();return response.status;};
  await publishOutboxEvent(queued._id);
  let state=await OutboxEvent.findById(queued._id);
  assert.equal(state.status,'pending');assert.equal(state.retryCount,1);
  assert.ok(state.nextRetryAt.getTime()>Date.now());
  assert.equal(await Notification.countDocuments({sourceEventId:receipt.eventId}),0);
  mode='lost_ack';await OutboxEvent.updateOne({_id:queued._id},{$set:{nextRetryAt:new Date(0)}});
  await publishOutboxEvent(queued._id);
  assert.equal((await OutboxEvent.findById(queued._id)).status,'pending');
  assert.equal(await Notification.countDocuments({sourceEventId:receipt.eventId}),1);
  const buyer=new mongoose.Types.ObjectId(),orderId=new mongoose.Types.ObjectId();
  await mongoose.connection.db.collection('users').insertOne({_id:buyer,name:'Buyer',email:'buyer@example.invalid',username:'buyer',isDeleted:false});
  const receipts=createCommerceReceipts({_id:orderId,listingId,buyerId:buyer,sellerId:recipient,
    listingTitle:'Purchased resource',amountMinor:999,currency:'USD'},'payment_verified',new Date());
  await Orders.collection.insertOne({_id:orderId,status:'completed',pendingCommerceEvents:receipts});
  OutboxEvent.findOneAndUpdate=()=>{throw new Error('Injected commerce queue outage');};
  try {assert.equal(await flushCommerceReceipts(),0);}
  finally {OutboxEvent.findOneAndUpdate=original;}
  assert.equal((await Orders.collection.findOne({_id:orderId})).pendingCommerceEvents.length,2);
  OutboxEvent.findOneAndUpdate=async(...args)=>{await original.apply(OutboxEvent,args);throw new Error('Injected post-persistence acknowledgement loss');};
  try {assert.equal(await flushCommerceReceipts(),0);}
  finally {OutboxEvent.findOneAndUpdate=original;}
  assert.equal((await Orders.collection.findOne({_id:orderId})).pendingCommerceEvents.length,2);
  assert.equal(await OutboxEvent.countDocuments({eventType:'marketplace.commerce.v1'}),2);
  assert.equal(await flushCommerceReceipts(),2);
  assert.equal(await flushCommerceReceipts(),0);
  assert.equal((await Orders.collection.findOne({_id:orderId})).pendingCommerceEvents.length,0);
  const commerce=await OutboxEvent.find({eventType:'marketplace.commerce.v1'});
  assert.equal(commerce.length,2);
  for(const queued of commerce){
    mode='lost_ack';await publishOutboxEvent(queued._id);
    assert.equal((await OutboxEvent.findById(queued._id)).status,'pending');
    assert.equal(await Notification.countDocuments({sourceEventId:queued.eventId}),1);
    const readAt=new Date();await Notification.updateOne({sourceEventId:queued.eventId},{$set:{readAt}});
    mode='normal';await OutboxEvent.updateOne({_id:queued._id},{$set:{nextRetryAt:new Date(0)}});
    await publishOutboxEvent(queued._id);
    assert.equal((await OutboxEvent.findById(queued._id)).status,'published');
    const notice=await Notification.findOne({sourceEventId:queued.eventId});
    assert.equal(notice.readAt.getTime(),readAt.getTime());
    assert.equal(notice.verb,'marketplace_commerce');
    assert.equal(String(notice.recipient),queued.data.recipientId);
    assert.equal(notice.metadata.role,queued.data.role);
    assert.equal(notice.metadata.amountMinor,999);
    assert.equal(notice.metadata.buyerId,undefined);
    const envelope={eventId:queued.eventId,eventType:queued.eventType,producer:queued.producer,version:queued.version,
      timestamp:queued.timestamp.toISOString(),data:queued.data};
    assert.equal(await send(envelope,jwt.sign({id:String(buyer)},process.env.JWT_SECRET,{expiresIn:'1h'})),401);
    const changed={...envelope,data:{...envelope.data,amountMinor:1}};
    assert.equal(await send(changed,signed(changed)),409);
    assert.equal(await send({...envelope,data:{...envelope.data,recipientId:String(actor)}},signed(envelope)),401);
  }
  // Even a correctly signed but over-scoped payload cannot put provider secrets in a private inbox.
  const invalid={eventId:randomUUID(),eventType:'marketplace.commerce.v1',producer:'marketplace-service',version:'1.0.0',
    timestamp:new Date().toISOString(),data:{...receipts[0].data,paymentIntentId:'pi_private'}};
  assert.equal(await send(invalid,signed(invalid)),400);
  const refundReceipts=createCommerceReceipts({_id:orderId,listingId,buyerId:buyer,sellerId:recipient,
    listingTitle:'Purchased resource',amountMinor:999,currency:'USD'},'refund_verified',new Date());
  await Orders.collection.updateOne({_id:orderId},{$push:{pendingCommerceEvents:{$each:refundReceipts}}});
  assert.equal(await flushCommerceReceipts(),2);
  await OutboxEvent.updateOne({eventId:refundReceipts[0].eventId},{$set:{status:'processing',leaseId:'expired-lease',nextRetryAt:new Date(0)}});
  await processOutboxQueue();
  for(const event of refundReceipts){
    assert.equal((await OutboxEvent.findOne({eventId:event.eventId})).status,'published');
    assert.equal(await Notification.countDocuments({sourceEventId:event.eventId}),1);
  }
  const readAt=new Date();await Notification.updateOne({sourceEventId:receipt.eventId},{$set:{readAt}});
  mode='normal';await OutboxEvent.updateOne({_id:queued._id},{$set:{nextRetryAt:new Date(0)}});
  await publishOutboxEvent(queued._id);
  assert.equal((await OutboxEvent.findById(queued._id)).status,'published');
  assert.equal(await Notification.countDocuments({sourceEventId:receipt.eventId}),1);
  assert.equal((await Notification.findOne({sourceEventId:receipt.eventId})).readAt.getTime(),readAt.getTime());
  const message={eventId:queued.eventId,eventType:queued.eventType,producer:queued.producer,version:queued.version,timestamp:queued.timestamp.toISOString(),data:queued.data};
  assert.equal(await send(message,jwt.sign({id:String(actor)},process.env.JWT_SECRET,{expiresIn:'1h'})),401);
  assert.equal(await send(message,jwt.sign({scope:'marketplace-notifications',requestHash:createHash('sha256').update(JSON.stringify(message)).digest('hex')},process.env.JWT_SECRET,
    {issuer:'quizfocus-marketplace-service',audience:'quizfocus-social-events',expiresIn:'30s'})),401);
  assert.equal(await send(message,signed(message,{expiresIn:-1})),401);
  assert.equal(await send({...message,data:{...message.data,notes:'tampered'}},signed(message)),401);
  const conflict={...message,data:{...message.data,notes:'different signed payload'}};
  assert.equal(await send(conflict,signed(conflict)),409);
  assert.equal(await send(message,signed(message)),200);
  const concurrent={...message,eventId:randomUUID()};
  assert.deepEqual(await Promise.all(Array.from({length:10},()=>send(concurrent,signed(concurrent)))),Array(10).fill(200));
  assert.equal(await Notification.countDocuments({sourceEventId:concurrent.eventId}),1);
  assert.equal(await send({padding:'x'.repeat(17000)},'invalid'),413);
  assert.equal(await Notification.countDocuments({sourceEventId:receipt.eventId}),1);
});
