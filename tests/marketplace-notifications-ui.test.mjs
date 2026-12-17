import assert from 'node:assert/strict';
import {after,afterEach,test} from 'node:test';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const app=new URL('../apps/desktop-web/',import.meta.url),require=createRequire(new URL('package.json',app));
const {JSDOM}=require('jsdom'),{build}=require('esbuild');
const dom=new JSDOM('<!doctype html><html lang="en"><title>Notifications</title><body></body></html>',{url:'http://localhost:5173'});
for(const [name,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement}))
  Object.defineProperty(globalThis,name,{configurable:true,value});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const React=require('react'),{MemoryRouter}=require('react-router-dom'),{render,screen,fireEvent,cleanup}=require('@testing-library/react');
const bundle=await build({absWorkingDir:fileURLToPath(app),entryPoints:['src/pages/Notifications/Notifications.jsx'],bundle:true,write:false,format:'cjs',platform:'node',jsx:'automatic',
  external:['react','react/jsx-runtime','react-router-dom'],loader:{'.css':'empty'},plugins:[{name:'notifications-api',setup(build){
    build.onResolve({filter:/api\/axios$|PageSearchContext$/},({path})=>({path,namespace:'notifications-api'}));
    build.onLoad({filter:/.*/,namespace:'notifications-api'},({path})=>({contents:path.endsWith('PageSearchContext')?'export const usePageSearch=()=>({query:""});':'export const AUTH_SESSION_EXPIRED_EVENT="mcq:auth-session-expired"; export default globalThis.notificationsHttp;'}));
  }}]});
function mount(){const result={exports:{}};new Function('require','module',bundle.outputFiles[0].text)(require,result);
  render(React.createElement(MemoryRouter,null,React.createElement(result.exports.default)));}
const listingId='0123456789abcdef01234567';
const notice={_id:'abcdef0123456789abcdef01',verb:'marketplace_moderation',actor:null,readAt:null,createdAt:new Date().toISOString(),
  metadata:{subjectType:'listing',subjectId:listingId,title:'Algebra study pack',decision:'verification_required',notes:'Provide <script>proof</script> privately.',url:'https://example.invalid/unsafe'}};
afterEach(()=>{cleanup();delete globalThis.notificationsHttp;});after(()=>dom.window.close());
test('private moderation notifications show clear feedback and open only the owned listing route',async()=>{
  globalThis.notificationsHttp={get:async()=>({data:{data:{notifications:[notice],unread:1}}}),patch:async()=>({})};
  mount();await screen.findByText('Verification requested: Algebra study pack');
  assert.ok(screen.getByText('Provide <script>proof</script> privately.'));
  assert.equal(document.querySelector('.notification-copy script'),null);
  assert.equal(screen.getByRole('link',{name:/Verification requested: Algebra study pack/}).getAttribute('href'),'/marketplace/manage/'+listingId+'/edit');
});
test('notification outages stay visible and retry loads the real result',async()=>{
  let requests=0;
  globalThis.notificationsHttp={get:async()=>{if(++requests===1)throw new Error('Unavailable');return {data:{data:{notifications:[notice],unread:1}}};}};
  mount();await screen.findByText('Notifications could not load. Try again.');
  assert.equal(screen.queryByText('No notifications yet')===null,true);
  fireEvent.click(screen.getByRole('button',{name:'Retry notifications'}));
  await screen.findByText('Verification requested: Algebra study pack');assert.equal(requests,2);
});

test('commerce notices distinguish verified sandbox purchases and sales and use only fixed owned routes',async()=>{
  const commerce={...notice,verb:'marketplace_commerce',metadata:{listingId,title:'Study pack',decision:'payment_verified',
    mode:'test',role:'buyer',url:'https://example.invalid/unsafe'}};
  globalThis.notificationsHttp={get:async()=>({data:{data:{notifications:[commerce,
    {...commerce,_id:'seller-notice',metadata:{...commerce.metadata,role:'seller'}},
    {...commerce,_id:'refund-notice',metadata:{...commerce.metadata,decision:'refund_verified'}}],unread:3}}}),patch:async()=>({})};
  mount();await screen.findByText('Purchase payment verified: Study pack');
  assert.equal(screen.getByRole('link',{name:/Purchase payment verified: Study pack/}).getAttribute('href'),'/marketplace/library');
  assert.equal(screen.getByRole('link',{name:/Sale payment verified: Study pack/}).getAttribute('href'),'/marketplace/manage/'+listingId+'/edit');
  assert.equal(screen.getByRole('link',{name:/Full refund verified: Study pack/}).getAttribute('href'),'/marketplace/library');
  assert.equal(screen.getAllByText(/Marketplace sandbox order/).length,3);
});
