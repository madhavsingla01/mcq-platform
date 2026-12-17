import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import IconNavigation from '../../components/ui/IconNavigation';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { Activity, ArrowDownToLine, Clock3, ListChecks, RefreshCw, Trophy, Users } from 'lucide-react';
import {
  StudioChallengeResponse, StudioConversionResponse, StudioDownloadsResponse, StudioReportResponse, StudioRetentionBenchmarkResponse, StudioRetentionResponse,
  StudioRevenueResponse, StudioSearchInsightsResponse, StudioTrendsResponse,
  type StudioChallenge, type StudioConversion, type StudioDownloads, type StudioReport, type StudioRetention, type StudioRetentionBenchmark,
  type StudioRevenue, type StudioSearchInsights, type StudioTrends,
} from '../../../../../contracts/v1/analytics.js';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import { sortedCopy } from '../../utils/sortedCopy';
import './Studio.css';

const pages = ['Overview', 'Content', 'Reach', 'Engagement', 'Audience', 'Revenue', 'Trends', 'Research', 'Advanced'] as const;
const metricLabels = {
  starts: 'Quiz starts', completions: 'Completions', abandonments: 'Recorded restarts',
  quizzesPublished: 'Quizzes published', challengesPublished: 'Challenges published',
  impressions: 'Explore impressions', attributedViews: 'Explore views',
  accuracy: 'Quiz answer accuracy',
  likesReceived: 'Likes received', commentsReceived: 'Comments posted', linkSharesRecorded: 'Link shares',
  participants: 'Ranked participations', submissions: 'Ranked submissions', seconds: 'Time spent (min)',
};
const deviceLabels = { desktop: 'Desktop', phone: 'Phone', tablet: 'Tablet', unknown: 'Unclassified' };
const audienceLabels = { 'signed-in': 'Signed-in learners', guest: 'Guests', unknown: 'Unclassified' };
const trafficLabels = { explore: 'Explore', search: 'QuizFocus search', unattributed: 'Unattributed' };
const followerLabels = {
  follower: 'Followers', 'non-follower': 'Non-followers', guest: 'Guests', creator: 'Creator', unknown: 'Unclassified',
};
type Metric = keyof typeof metricLabels;
function isMetric(value: unknown): value is Metric {
  return typeof value === 'string' && Object.hasOwn(metricLabels, value);
}
type Saved = { name: string; query: string; metric: Metric };
const count = new Intl.NumberFormat();
const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const pace = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const day = 86_400_000;
const utc = (millis: number) => new Date(millis).toISOString().slice(0, 10);
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const reportTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const rangeLabel = ({ from, to }: StudioReport['range']) => `${shortDate.format(new Date(from))} – ${shortDate.format(new Date(to))}`;
const accuracyPercent = (correct: number, graded: number) => graded ? 100 * correct / graded : null;
const percentLabel = (value: number | null) => value === null ? '—' : `${decimal.format(value)}%`;
const metricValue = (point: StudioReport['summary'], key: Metric) => {
  if (key === 'accuracy') return accuracyPercent(point.correctAnswers, point.gradedAnswers);
  return key === 'seconds' ? point.seconds / 60 : point[key];
};
const metricLabel = (value: number | null, key: Metric) =>
  key === 'accuracy' ? percentLabel(value) : value === null ? '—' : decimal.format(value);

function readSaved(key: string): Saved[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry: unknown): entry is Saved => typeof entry === 'object' && entry !== null &&
      'name' in entry && typeof entry.name === 'string' && 'query' in entry && typeof entry.query === 'string' &&
      'metric' in entry && isMetric(entry.metric)).slice(0, 50);
  } catch {
    return [];
  }
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="studio-panel">
    <div className="studio-panel-heading"><h2>{title}</h2>{action}</div>
    {children}
  </section>;
}

function Stat({ label, value, note, icon }: { label: string; value: string | number; note?: string; icon?: ReactNode }) {
  return <div className="studio-stat">
    <div className="studio-stat-label">{label}{icon}</div>
    <strong>{typeof value === 'number' ? count.format(value) : value}</strong>
    {note && <small>{note}</small>}
  </div>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="studio-empty">{children}</p>;
}

function MetricStatus({ items }: { items: ReadonlyArray<readonly [string, string]> }) {
  return <dl className="studio-status-list">{items.map(([label, reason]) =>
    <div key={label}><dt>{label}</dt><dd>{reason}</dd></div>,
  )}</dl>;
}

function DataTable({ name, columns, rows }: { name: string; columns: string[]; rows: ReactNode[][] }) {
  const title = useId();
  if (!rows.length) return <Empty>No records for this selection.</Empty>;
  return <div role="region" aria-labelledby={title} tabIndex={0} className="studio-table-wrap">
    <table>
      <caption id={title} className="studio-visually-hidden">{name}</caption>
      <thead><tr>{columns.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(([first, ...values], index) => <tr key={index}>
        <th scope="row">{first}</th>
        {values.map((value, column) => <td key={column}>{value}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

type MarketplaceReportRange = StudioReport['range'] & { refresh: number };

function useMarketplaceReport<T>(path: string, schema: { parse: (value: unknown) => { data: T } },
  { from, to, refresh }: MarketplaceReportRange) {
  const [result, setResult] = useState<T | null>();
  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    void api.get<unknown>(path, { params: { from, to }, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult(schema.parse(data).data);
      })
      .catch(() => { if (!controller.signal.aborted) setResult(null); });
    return () => controller.abort();
  }, [path, schema, from, to, refresh]);
  return result;
}

function RevenueReport({ from, to, refresh }: MarketplaceReportRange) {
  const result = useMarketplaceReport('/analytics/studio/revenue', StudioRevenueResponse, { from, to, refresh });

  const totals = new Map<StudioRevenue['daily'][number]['currency'], StudioRevenue['daily'][number]>();
  const daily = result?.range.from === from && result.range.to === to ? result.daily : [];
  for (const row of daily) {
    const previous = totals.get(row.currency);
    totals.set(row.currency, previous ? {
      ...row,
      sales: previous.sales + row.sales,
      fullRefunds: previous.fullRefunds + row.fullRefunds,
      salesMinor: previous.salesMinor + row.salesMinor,
      fullRefundsMinor: previous.fullRefundsMinor + row.fullRefundsMinor,
      sellerSalesMinor: previous.sellerSalesMinor + row.sellerSalesMinor,
      sellerRefundsMinor: previous.sellerRefundsMinor + row.sellerRefundsMinor,
      commissionMinor: previous.commissionMinor + row.commissionMinor,
    } : row);
  }
  const columns = ['Currency', 'Sales', 'Sales subtotal', 'Seller share', 'Commission', 'Full refunds',
    'Refunded subtotal', 'Refunded seller share'];
  const cells = (row: StudioRevenue['daily'][number]) => {
    const currency = new Intl.NumberFormat(undefined, {
      style: 'currency', currency: row.currency, currencyDisplay: 'code',
    });
    const amount = (minor: number) => currency.format(minor / 100);
    return [row.currency, count.format(row.sales), amount(row.salesMinor), amount(row.sellerSalesMinor),
      amount(row.commissionMinor), count.format(row.fullRefunds), amount(row.fullRefundsMinor), amount(row.sellerRefundsMinor)];
  };

  return <>
    <MarketplaceConversion from={from} to={to} refresh={refresh} />
    <MarketplaceDownloads from={from} to={to} refresh={refresh} />
    <Section title="Marketplace sandbox sales">
      <p className="studio-muted">Test payments and full refunds across your listings. Subtotals exclude tax.</p>
      {result === undefined ? <p role="status" className="studio-empty">Loading Marketplace activity…</p>
        : result === null ? <p role="alert" className="studio-empty">Marketplace activity could not load. Refresh to try again.</p>
          : <DataTable name="Sandbox totals by currency" columns={columns} rows={[...totals.values()].map(cells)} />}
    </Section>
    {daily.length > 0 && <Section title="Daily payments and refunds">
      <DataTable name="Sandbox payment activity by UTC date and currency" columns={['Date (UTC)', ...columns]}
        rows={daily.map(row => [row.date, ...cells(row)])} />
    </Section>}
    <Section title="Production revenue">
      <MetricStatus items={[
        ['Marketplace earnings and payouts', 'Marketplace checkout currently runs in sandbox mode.'],
        ['Ads, memberships, and tips', 'These revenue sources are unavailable in QuizFocus.'],
        ['CPM, ad impressions, and monetized playbacks', 'Requires ad delivery and billing data.'],
      ]} />
    </Section>
  </>;
}

function MarketplaceConversion({ from, to, refresh }: MarketplaceReportRange) {
  const result = useMarketplaceReport('/analytics/studio/conversion', StudioConversionResponse, { from, to, refresh });

  const active = result?.range.from === from && result.range.to === to ? result : null;
  const columns = ['Visits', 'Previewed visits', 'Visits with free claims', 'Visits with sandbox purchases', 'Conversion'];
  const cells = (row: StudioConversion['summary']) => [
    count.format(row.visits), count.format(row.previews), count.format(row.freeClaims), count.format(row.paidPurchases),
    percentLabel(accuracyPercent(row.converted, row.visits)),
  ];
  return <Section title="Marketplace conversion">
    {result === null ? <p role="alert" className="studio-empty">Conversion could not load. Refresh to try again.</p>
      : !active ? <p role="status" className="studio-empty">Loading listing visits…</p>
        : <>
          <div className="studio-stats">
            <Stat label="Listing visits" value={active.summary.visits} />
            <Stat label="Previewed visits" value={active.summary.previews} />
            <Stat label="Visits with free claims" value={active.summary.freeClaims} />
            <Stat label="Visits with sandbox purchases" value={active.summary.paidPurchases} />
            <Stat label="Conversion" value={percentLabel(accuracyPercent(active.summary.converted, active.summary.visits))} />
          </div>
          <p className="studio-muted">Counts one visit per signed-in viewer per listing per UTC day. A visit converts if it leads to a free claim or verified sandbox purchase within {active.attributionDays} days. Recent visits can still convert.</p>
          <DataTable name="Most visited Marketplace listings" columns={['Listing', ...columns]}
            rows={active.listings.map(row => [row.title, ...cells(row)])} />
          {active.daily.length > 0 && <details className="studio-data-details">
            <summary>View daily conversion</summary>
            <DataTable name="Marketplace conversion by visit date" columns={['Visit date (UTC)', ...columns]}
              rows={active.daily.map(row => [row.date, ...cells(row)])} />
          </details>}
        </>}
  </Section>;
}

function MarketplaceDownloads({ from, to, refresh }: MarketplaceReportRange) {
  const result = useMarketplaceReport('/analytics/studio/downloads', StudioDownloadsResponse, { from, to, refresh });
  const active = result?.range.from === from && result.range.to === to ? result : null;
  const columns = ['Total downloads', 'Free licenses', 'Purchased licenses', 'Other licenses'];
  const cells = (row: StudioDownloads['summary']) =>
    [row.downloads, row.freeDownloads, row.purchaseDownloads, row.otherDownloads].map(value => count.format(value));
  return <Section title="Marketplace file downloads">
    <p className="studio-muted">Counts files served in full, once per viewer, listing, and file each UTC day.</p>
    {result === null ? <p role="alert" className="studio-empty">Downloads could not load. Refresh to try again.</p>
      : !active ? <p role="status" className="studio-empty">Loading file downloads…</p>
        : <>
          <div className="studio-stats">
            <Stat label="Total downloads" value={active.summary.downloads} />
            <Stat label="Free licenses" value={active.summary.freeDownloads} />
            <Stat label="Purchased licenses" value={active.summary.purchaseDownloads} />
            <Stat label="Other licenses" value={active.summary.otherDownloads} />
          </div>
          <DataTable name="Marketplace downloads by listing" columns={['Listing', ...columns]}
            rows={active.listings.map(row => [row.title, ...cells(row)])} />
          {active.daily.length > 0 && <details className="studio-data-details">
            <summary>View daily downloads</summary>
            <DataTable name="Marketplace downloads by UTC date" columns={['Date (UTC)', ...columns]}
              rows={active.daily.map(row => [row.date, ...cells(row)])} />
          </details>}
        </>}
  </Section>;
}

function Trend({ report, metric }: { report: StudioReport; metric: Metric }) {
  const points = report.daily;
  const values = points.map(point => metricValue(point, metric));
  const max = metric === 'accuracy' ? 100 : Math.max(1, ...values.map(value => value ?? 0));
  const hasValues = metric === 'accuracy' ? values.some(value => value !== null) : values.some(value => (value ?? 0) > 0);
  return <>
    {hasValues ? <div className="studio-chart" aria-hidden="true">
      {points.map((point, index) => {
        const value = values[index] ?? null;
        return <div key={point.date} className="studio-chart-column" title={`${point.date} · ${metricLabel(value, metric)}`}>
          <span style={{ height: `${(value ?? 0) / max * 100}%` }} />
        </div>;
      })}
    </div> : <Empty>No {metricLabels[metric].toLowerCase()} recorded in this range.</Empty>}
    {hasValues && <div className="studio-axis"><span>{report.range.from}</span><span>{report.range.to}</span></div>}
    <details className="studio-data-details">
      <summary>View daily data</summary>
      <DataTable name="Daily performance" columns={['Date (UTC)', metricLabels[metric]]} rows={points.map(row =>
        [row.date, metricLabel(metricValue(row, metric), metric)],
      )} />
    </details>
  </>;
}

function Breakdown({ name, data }: { name: string; data: Array<{ label: string; count: number }> }) {
  return <DataTable name={name} columns={[name, 'Recorded events']}
    rows={data.map(row => [row.label, count.format(row.count)])} />;
}

function FollowerActivity({ rows }: { rows: NonNullable<StudioReport['attemptSegments']>['followers'] }) {
  return <>
    <DataTable name="Attempt activity by follower status"
      columns={['Follower status', 'Starts', 'Completions', 'Quiz time']}
      rows={(rows ?? []).map(row => [
        followerLabels[row.segment], count.format(row.starts), count.format(row.completions),
        row.timedCompletions ? `${decimal.format(row.seconds / 60)} min` : '—',
      ])} />
    <p className="studio-muted">Follower status is recorded when the attempt starts. Quiz time comes from timed completions.</p>
  </>;
}

function ChallengePerformance({ contentId, from, to, refresh }: StudioReport['range'] & { contentId: string; refresh: number }) {
  const [result, setResult] = useState<StudioChallenge | null>();
  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    void api.get<unknown>('/analytics/studio/challenge', {
      params: { contentId, from, to }, signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setResult(StudioChallengeResponse.parse(data).data);
    }).catch(() => {
      if (!controller.signal.aborted) setResult(null);
    });
    return () => controller.abort();
  }, [contentId, from, to, refresh]);

  if (!result) return <Section title="Challenge performance">
    {result === undefined ? <p role="status" className="studio-muted">Loading challenge activity…</p>
      : <p role="alert" className="studio-empty">Challenge activity could not load. Refresh to try again.</p>}
  </Section>;

  return <>
    <Section title="Challenge participation">
      <div className="studio-stats">
        <Stat label="Ranked joins" value={result.joins} />
        <Stat label="Ranked submissions" value={result.submissions} />
        <Stat label="Active attempts" value={result.activeAttempts} note="At the end of the selected window" />
      </div>
      <p className="studio-muted">Counts cover the whole challenge. Activity is recorded through {reportTime.format(new Date(result.observedThrough))} UTC.</p>
      {result.isQuarantined && <p className="studio-muted">
        {result.deadlineAt
          ? `Scores, completion rates, and timing open after ${reportTime.format(new Date(result.deadlineAt))} UTC.`
          : 'Scores and timing remain sealed until the challenge has a recorded deadline.'}
      </p>}
      <details className="studio-data-details">
        <summary>View daily participation</summary>
        <DataTable name="Challenge participation by day" columns={['Date (UTC)', 'Ranked joins', 'Ranked submissions']}
          rows={result.daily.map(row => [row.date, count.format(row.joins), count.format(row.submissions)])} />
      </details>
    </Section>
    {!result.isQuarantined && <Section title="Final results"
      action={<Link className="studio-text-link" to={`/challenges/${result.challengeId}/leaderboard`}>Official standings</Link>}>
      <div className="studio-stats">
        <Stat label="Deadline completion" value={result.results.deadlineCompletionRate === null ? '—'
          : `${decimal.format(result.results.deadlineCompletionRate)}%`}
          note={`${count.format(result.results.onTimeCohortSubmissions)} of ${count.format(result.joins)} joins submitted on time`} />
        <Stat label="Late submissions" value={result.results.lateSubmissions} />
        <Stat label="Average score" value={result.results.averageScorePercent === null ? '—'
          : `${decimal.format(result.results.averageScorePercent)}%`} />
        <Stat label="Average completion time" value={result.results.averageDurationMs === null ? '—'
          : `${decimal.format(result.results.averageDurationMs / 1000)} s`} note="Among timed submissions" />
      </div>
      <div className="studio-split">
        <DataTable name="Score distribution" columns={['Score', 'Submissions']}
          rows={result.results.scored ? result.results.scoreDistribution.map(row => [row.range, count.format(row.count)]) : []} />
        <DataTable name="Completion time distribution" columns={['Completion time', 'Submissions']}
          rows={result.results.timed ? result.results.durationDistribution.map(row => [row.range, count.format(row.count)]) : []} />
      </div>
    </Section>}
  </>;
}

async function fetchQuestionRetention(contentId: string, from: string, to: string, segments: string, signal: AbortSignal) {
  const params = new URLSearchParams(segments);
  params.set('contentId', contentId);
  params.set('from', from);
  params.set('to', to);
  const { data } = await api.get<unknown>('/analytics/studio/retention', { params, signal });
  return StudioRetentionResponse.parse(data).data;
}

function retentionHighlights(questions: StudioRetention['questions']) {
  let drop: { question: number; change: number } | undefined;
  let rise: { question: number; change: number } | undefined;
  for (let index = 1; index < questions.length; index += 1) {
    const left = questions[index - 1];
    const right = questions[index];
    if (!left || !right || right.question !== left.question + 1 ||
        (left.recordedEligible ?? 0) < 5 || (right.recordedEligible ?? 0) < 5) continue;
    const change = 100 * right.reached / (right.recordedEligible ?? 1) - 100 * left.reached / (left.recordedEligible ?? 1);
    if (change <= -1 && (!drop || change < drop.change)) drop = { question: right.question, change };
    if (change >= 1 && (!rise || change > rise.change)) rise = { question: right.question, change };
  }
  return { drop, rise };
}

function RetentionBenchmark({ contentId, questions, refresh }: {
  contentId: string;
  questions: StudioRetention['questions'];
  refresh: number;
}) {
  const [requests, setRequests] = useState(0);
  const [benchmark, setBenchmark] = useState<StudioRetentionBenchmark | null>();
  useEffect(() => {
    if (!requests) return;
    const controller = new AbortController();
    setBenchmark(undefined);
    void api.get<unknown>('/analytics/studio/retention-benchmark', { params: { contentId }, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setBenchmark(StudioRetentionBenchmarkResponse.parse(data).data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setBenchmark(null);
      });
    return () => controller.abort();
  }, [contentId, requests, refresh]);

  const first = questions.find(row => row.question === 1);
  const { drop, rise } = retentionHighlights(questions);
  const ownRates = new Map(questions.map(row => [row.question, accuracyPercent(row.reached, row.recordedEligible ?? 0)]));
  return <Section title="Retention highlights" action={(requests === 0 || benchmark === null) &&
    <button type="button" onClick={() => setRequests(value => value + 1)}>
      {requests === 0 ? 'Compare with similar quizzes' : 'Retry comparison'}
    </button>}>
    {first?.recordedEligible || drop || rise ? <div className="studio-stats">
      {first?.recordedEligible ? <Stat label="Opening question reach"
        value={percentLabel(ownRates.get(1) ?? null)} note={`${count.format(first.recordedEligible)} attempts with recorded progress`} /> : null}
      {drop && <Stat label="Largest dip" value={`${decimal.format(drop.change)} pp`} note={`At question ${drop.question}`} />}
      {rise && <Stat label="Largest rise" value={`+${decimal.format(rise.change)} pp`} note={`At question ${rise.question}`} />}
    </div> : <Empty>No recorded question progress in this selection.</Empty>}
    {(drop || rise) && <p className="studio-muted">Changes between adjacent questions use at least five observations at each position. pp means percentage points.</p>}
    {requests > 0 && (benchmark === undefined ? <p role="status" className="studio-muted">Loading comparable quiz data…</p>
      : benchmark === null ? <p role="alert" className="studio-muted">The benchmark could not load.</p>
        : benchmark.points.length === 0 ? <Empty>Too few comparable public quizzes have recorded progress for this benchmark.</Empty>
          : <>
            <p className="studio-muted">Similar public quizzes · {rangeLabel(benchmark.range)} UTC. The benchmark uses signed-in attempts with recorded progress and rounds reach to the nearest 5 percentage points. Your reach follows the selected dates and filters.</p>
            <DataTable name="Question reach compared with similar public quizzes" columns={['Question position', 'Your reach', 'Comparable quiz reach']}
              rows={benchmark.points.map(point => [point.question, percentLabel(ownRates.get(point.question) ?? null), percentLabel(point.reachPercent)])} />
          </>)}
  </Section>;
}

function QuizRetentionOverview({ contentId, from, to, segments, refresh }: StudioReport['range'] & {
  contentId: string; segments: string; refresh: number;
}) {
  const [result, setResult] = useState<StudioRetention | null>();
  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    void fetchQuestionRetention(contentId, from, to, segments, controller.signal)
      .then(report => { if (!controller.signal.aborted) setResult(report); })
      .catch(() => { if (!controller.signal.aborted) setResult(null); });
    return () => controller.abort();
  }, [contentId, from, to, segments, refresh]);
  if (result) return <RetentionBenchmark contentId={contentId} questions={result.questions} refresh={refresh} />;
  return <Section title="Retention highlights">
    {result === undefined ? <p role="status" className="studio-muted">Loading quiz progress…</p>
      : <p role="alert" className="studio-muted">Quiz progress could not load. Refresh to try again.</p>}
  </Section>;
}

function QuestionRetention({ contentId, category, catalog, from, to, comparison, comparisonId, onComparisonChange,
  segments, refresh }: StudioReport['range'] & {
  contentId: string;
  category: string;
  catalog: StudioReport['retentionCatalog'];
  comparison: StudioReport['range'];
  comparisonId: string;
  onComparisonChange: (id: string) => void;
  segments: string;
  refresh: number;
}) {
  const [retention, setRetention] = useState<StudioRetention | null>();
  const [baseline, setBaseline] = useState<StudioRetention | null>();
  const comparisonQuiz = catalog?.find(quiz => quiz.id === comparisonId);
  const compareId = comparisonQuiz?.id ?? contentId;
  const { from: compareFrom, to: compareTo } = comparison;
  useEffect(() => {
    const controller = new AbortController();
    setRetention(undefined);
    void fetchQuestionRetention(contentId, from, to, segments, controller.signal)
      .then(report => { if (!controller.signal.aborted) setRetention(report); })
      .catch(() => { if (!controller.signal.aborted) setRetention(null); });
    return () => controller.abort();
  }, [contentId, from, to, segments, refresh]);
  useEffect(() => {
    const controller = new AbortController();
    setBaseline(undefined);
    void fetchQuestionRetention(compareId, compareFrom, compareTo, segments, controller.signal)
      .then(report => { if (!controller.signal.aborted) setBaseline(report); })
      .catch(() => { if (!controller.signal.aborted) setBaseline(null); });
    return () => controller.abort();
  }, [compareId, compareFrom, compareTo, segments, refresh]);
  const previousQuestions = new Map(baseline?.questions.map(row => [row.question, row]));
  const reach = (row: StudioRetention['questions'][number]) => `${decimal.format(100 * row.reached / row.eligible)}%`;
  const comparable = sortedCopy(catalog ?? [], (a, b) =>
    Number(b.category === category) - Number(a.category === category) || a.title.localeCompare(b.title),
  );
  const applyComparison = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('comparison');
    if (value === '' || comparable.some(item => item.id === value)) onComparisonChange(String(value));
  };

  return <><Section title="Question retention" action={comparable.length > 0 && <search>
    <form aria-label="Question retention comparison" className="studio-toolbar" method="get" onSubmit={applyComparison}>
      <label className="studio-inline-label">Compare with
        <select name="comparison" key={compareId} defaultValue={comparisonQuiz?.id ?? ''}>
          <option value="">Same quiz</option>
          {comparable.map(quiz => <option key={quiz.id} value={quiz.id}>{quiz.title}</option>)}
        </select>
      </label>
      <button type="submit">Apply comparison</button>
    </form>
  </search>}>
    {retention === undefined ? <p role="status" className="studio-muted">Loading quiz progress…</p>
      : retention === null ? <p role="alert" className="studio-empty">Quiz progress could not load. Refresh to try again.</p>
        : retention.attempts === 0 ? <Empty>No attempts started in this date range.</Empty>
          : <>
            <div className="studio-stats">
              <Stat label="Started" value={retention.attempts} />
              <Stat label="Submitted" value={retention.submitted} />
              <Stat label="Unsubmitted" value={retention.attempts - retention.submitted} />
              <Stat label="Abandoned by restarting" value={retention.explicitlyAbandoned} />
              <Stat label="No recorded question activity" value={retention.withoutProgress} />
            </div>
            <DataTable name="Question retention by position"
              columns={['Question position', 'Reached', 'Answer activity', 'Reach',
                ...(baseline?.attempts ? ['Comparison reach'] : []),
                'Last reached in unsubmitted attempts', 'Last reached before restarting']}
              rows={retention.questions.map(row => {
                const previous = previousQuestions.get(row.question);
                return [
                  row.question, count.format(row.reached), count.format(row.answered), reach(row),
                  ...(baseline?.attempts ? [previous ? reach(previous) : '—'] : []),
                  count.format(row.lastReachedUnsubmitted),
                  count.format(row.lastReachedAbandoned),
                ];
              })} />
            <p className="studio-muted">
              Includes attempts started in the selected period and progress saved by its end.
              Reach uses the number of attempts that contained each position. Unsubmitted attempts can still be in progress.
              Restarts are counted when QuizFocus records a restart that leaves an attempt unsubmitted.
              {segments.includes('device=') ? ' Device filters use the device that started the attempt.' : ''}
            </p>
            {baseline?.attempts ? <p className="studio-muted">
              {comparisonQuiz?.title ?? 'Same quiz'} · {rangeLabel(comparison)} (UTC).
              {comparisonQuiz && ' Comparisons use displayed question positions.'}
            </p> : baseline === null ? <p className="studio-muted">Comparison could not load.</p>
              : baseline && <p className="studio-muted">No attempts started in the comparison period.</p>}
          </>}
  </Section>
  {retention && <RetentionBenchmark contentId={contentId} questions={retention.questions} refresh={refresh} />}
  {retention?.accuracy && <Section title="Question difficulty">
    {retention.accuracy.graded > 0 ? <>
      <div className="studio-stats">
        <Stat label="Answer accuracy" value={percentLabel(accuracyPercent(retention.accuracy.correct, retention.accuracy.graded))}
          note={`${count.format(retention.accuracy.correct)} of ${count.format(retention.accuracy.graded)} graded answers correct`} />
      </div>
      <DataTable name="Question difficulty by correct-answer rate" columns={['Question', 'Graded answers', 'Correct', 'Correct-answer rate']}
        rows={retention.accuracy.questions.map(row => [
          <>{row.questionNumber === null ? 'Earlier question' : `Question ${row.questionNumber}`}{row.prompt && ` · ${row.prompt}`}</>,
          count.format(row.graded), count.format(row.correct), percentLabel(accuracyPercent(row.correct, row.graded)),
        ])} />
      {retention.accuracy.omitted > 0 && <p className="studio-muted">
        Showing the first {count.format(retention.accuracy.questions.length)} questions by correct-answer rate.
      </p>}
    </> : <Empty>No graded answers in submitted attempts for this selection.</Empty>}
    <p className="studio-muted">Uses finalized answers from attempts started in the selected dates. Skipped questions are excluded.</p>
  </Section>}</>;
}

function TopicDemand({ report, loading, audience = false }: { report?: StudioSearchInsights; loading: boolean; audience?: boolean }) {
  if (loading) return <p role="status" className="studio-muted">Loading search demand…</p>;
  if (audience && !report?.audienceTopics) return <Empty>Audience search demand is currently unavailable.</Empty>;
  const topics = audience ? report?.audienceTopics : report?.topics;
  return <>
    <DataTable name={audience ? 'Audience search demand' : 'Platform search demand'}
      columns={['Topic', 'Searches', 'Volume index']} rows={(topics ?? []).map(topic =>
      [topic.topic, count.format(topic.searches), topic.relativeVolume],
    )} />
    {report && <p className="studio-muted">
      {rangeLabel(report.range)} · {audience
        ? 'Topics searched by at least five signed-in learners who started one of your quizzes during this period.'
        : 'Each signed-in viewer counts once per topic per day.'} The busiest topic has an index of 100.
    </p>}
  </>;
}

function PeerTrends({ to, refresh }: { to: string; refresh: number }) {
  const [trends, setTrends] = useState<StudioTrends | null>();
  useEffect(() => {
    const controller = new AbortController();
    setTrends(undefined);
    void api.get<unknown>('/analytics/studio/trends', { params: { to }, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setTrends(StudioTrendsResponse.parse(data).data);
      })
      .catch(() => { if (!controller.signal.aborted) setTrends(null); });
    return () => controller.abort();
  }, [to, refresh]);

  if (!trends) return <Section title="Public quiz trends">
    {trends === undefined ? <p role="status" className="studio-muted">Loading public quiz trends…</p>
      : <p role="alert" className="studio-empty">Quiz trends could not load. Refresh to try again.</p>}
  </Section>;

  const quizLink = (quiz: StudioTrends['recent'][number]) => <Link to={`/quiz/${quiz.quizId}`}>{quiz.title}</Link>;
  return <>
    <Section title="Breakout quizzes">
      <p className="studio-muted">{trends.categories.length
        ? `Public quizzes in your catalog’s categories · ${trends.categories.join(', ')}`
        : 'Public quizzes across QuizFocus'}</p>
      <DataTable name="Public quizzes with increasing Explore opens"
        columns={['Quiz', 'Category', `Opens · ${rangeLabel(trends.current)}`, `Opens · ${rangeLabel(trends.comparison)}`]}
        rows={trends.breakouts.map(row => [quizLink(row), row.category, count.format(row.opens),
          row.previousOpens === null ? 'Below 5' : count.format(row.previousOpens),
        ])} />
      <p className="studio-muted">Ranked by the increase in Explore opens across two seven-day periods of complete UTC days.</p>
    </Section>
    <Section title="Recent quizzes gaining traction">
      <DataTable name="Recently published public quizzes by Explore opens" columns={['Quiz', 'Category', 'Published (UTC)', 'Explore opens']}
        rows={trends.recent.map(row => [quizLink(row), row.category, row.publishedAt?.slice(0, 10) ?? '—', count.format(row.opens)])} />
      <p className="studio-muted">
        Quizzes published {rangeLabel(trends.recentPublished ?? trends.recentCreated)} with at least five Explore opens from {rangeLabel(trends.current)} (UTC).
      </p>
    </Section>
  </>;
}

function download(report: StudioReport) {
  const segmented = report.attemptSegments?.applied === true ||
    report.traffic?.selection === 'search' || report.traffic?.selection === 'unattributed';
  const header = 'Date (UTC),Quiz starts,Completions,Ranked participations,Ranked submissions,Recorded restarts,Graded answers,Correct answers,Accuracy (%),Timed completions,Time spent (seconds)' +
    (segmented ? '' : ',Explore impressions,Explore views') +
    (report.socialActivityAvailable ? ',Likes received,Comments posted,Link shares' : '') +
    (report.publication ? ',Quizzes published,Challenges published' : '');
  const rows = report.daily.map(row => {
    const accuracy = accuracyPercent(row.correctAnswers, row.gradedAnswers);
    const fields = [row.date, row.starts, row.completions, row.participants, row.submissions,
      row.abandonments, row.gradedAnswers, row.correctAnswers, accuracy === null ? '' : Number(accuracy.toFixed(2)),
      row.timedCompletions, row.seconds];
    if (!segmented) fields.push(row.impressions, row.attributedViews);
    if (report.socialActivityAvailable) fields.push(row.likesReceived, row.commentsReceived, row.linkSharesRecorded);
    if (report.publication) fields.push(row.quizzesPublished, row.challengesPublished);
    return fields.join(',');
  });
  const href = URL.createObjectURL(new Blob([[header, ...rows].join('\r\n')], { type: 'text/csv;charset=UTF-8' }));
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = `quizfocus-analytics-${report.range.from}-${report.range.to}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export default function Studio() {
  const [params, setParams] = useSearchParams();
  const section = pages.find(page => page.toLowerCase() === params.get('tab')) ?? 'Overview';
  const [selectedMetric, setMetric] = useState<Metric>('starts');
  const [report, setReport] = useState<StudioReport>();
  const segmented = report?.attemptSegments?.applied === true;
  const source = report?.traffic?.selection ?? 'all';
  const exploreAvailable = !segmented && (source === 'all' || source === 'explore');
  const exploreAttempts = report?.traffic?.attempts.find(row => row.source === 'explore');
  const metricEntries = Object.keys(metricLabels).filter(isMetric).map((key): [Metric, string] => [key, metricLabels[key]])
    .filter(([key]) => exploreAvailable || (key !== 'impressions' && key !== 'attributedViews'))
    .filter(([key]) => report?.publication || (key !== 'quizzesPublished' && key !== 'challengesPublished'))
    .filter(([key]) => report?.socialActivityAvailable ||
      (key !== 'likesReceived' && key !== 'commentsReceived' && key !== 'linkSharesRecorded'));
  const metric = metricEntries.some(([key]) => key === selectedMetric) ? selectedMetric : 'starts';
  const [insights, setInsights] = useState<StudioSearchInsights>();
  const [insightState, setInsightState] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [reportName, setReportName] = useState('');
  const [notice, setNotice] = useState('');
  const auth = useAuthStore();
  const savedKey = `quizfocus-studio-v1/${auth.user?._id ?? auth.user?.id ?? 'session'}`;
  const [saved, setSaved] = useState<Saved[]>(() => readSaved(savedKey));
  useEffect(() => setSaved(readSaved(savedKey)), [savedKey]);
  const tabParams = new URLSearchParams(params);
  tabParams.delete('tab');
  tabParams.delete('retentionCompare');
  const filters = tabParams.toString();
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailure('');
    void api.get<unknown>('/analytics/studio', { params: new URLSearchParams(filters), signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setReport(StudioReportResponse.parse(data).data);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setReport(undefined);
        const status = isAxiosError(error) ? error.response?.status : undefined;
        setFailure(status === 502 || status === 503 || status === 504
          ? 'Analytics is temporarily unavailable. Your filters are saved; try again shortly.'
          : isAxiosError(error) ? error.apiFailure?.message ?? 'Analytics could not load. Try again.'
            : 'Analytics could not load. Try again.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, refresh]);
  useEffect(() => {
    if (section !== 'Overview') return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setRefresh(value => value + 1);
    }, 60_000);
    return () => clearInterval(timer);
  }, [section]);
  const insightEnd = report?.range.to;
  const showInsights = section === 'Trends' || section === 'Research';
  useEffect(() => {
    if (!showInsights || !insightEnd) return;
    const controller = new AbortController();
    setInsightState('loading');
    void api.get<unknown>('/analytics/studio/search-insights', { params: { to: insightEnd }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setInsights(StudioSearchInsightsResponse.parse(data).data);
        setInsightState('loaded');
      })
      .catch(() => { if (!controller.signal.aborted) setInsightState('error'); });
    return () => controller.abort();
  }, [showInsights, insightEnd, refresh]);

  function preset(days: number) {
    const next = new URLSearchParams(params);
    next.set('from', utc(Date.now() - (days - 1) * day));
    next.set('to', utc(Date.now()));
    next.delete('compareFrom');
    next.delete('compareTo');
    setParams(next);
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = new URLSearchParams({ tab: 'advanced' });
    const keys = ['from', 'to', 'compareFrom', 'compareTo', 'contentId'] as const;
    for (const key of keys) {
      const value = form.get(key);
      if (typeof value === 'string' && value) query.set(key, value);
    }
    const format = form.get('format');
    if (format === 'quiz' || format === 'challenge') query.set('format', format);
    const audience = form.get('audience');
    if (typeof audience === 'string' && Object.hasOwn(audienceLabels, audience)) query.set('audience', audience);
    const device = form.get('device');
    if (typeof device === 'string' && Object.hasOwn(deviceLabels, device)) query.set('device', device);
    const source = form.get('source');
    if (typeof source === 'string' && Object.hasOwn(trafficLabels, source)) query.set('source', source);
    const follower = form.get('follower');
    if (typeof follower === 'string' && Object.hasOwn(followerLabels, follower)) query.set('follower', follower);
    const retentionCompare = params.get('retentionCompare');
    if (retentionCompare && query.get('contentId') === params.get('contentId')) query.set('retentionCompare', retentionCompare);
    setParams(query);
  }

  function updateSaved(next: Saved[]) {
    try {
      localStorage.setItem(savedKey, JSON.stringify(next));
      setSaved(next);
      return true;
    } catch {
      setNotice('This browser could not save the report.');
      return false;
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = reportName.trim();
    if (!report || !name || saved.length >= 50) return;
    const query = new URLSearchParams(params);
    query.set('from', report.range.from);
    query.set('to', report.range.to);
    if (updateSaved([...saved, { name, query: query.toString(), metric }])) {
      setReportName('');
      setNotice('Report saved on this device.');
    }
  }

  const metricSelect = <label className="studio-inline-label">Metric
    <select value={metric} onChange={event => {
      const key = event.target.value;
      if (isMetric(key)) setMetric(key);
    }}>
      {metricEntries.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  </label>;
  const summary = report?.summary;
  const typical = report?.typicalPerformance;
  const retentionQuiz = report?.items.find(item =>
    item.id === params.get('contentId') && item.format === 'quiz' && item.inCatalog && item.retentionEligible !== false,
  );
  const selectedChallenge = report?.items.find(item =>
    item.id === params.get('contentId') && item.format === 'challenge' && item.inCatalog,
  );
  const retentionSegments = new URLSearchParams();
  for (const key of ['audience', 'device', 'follower', 'source']) {
    const value = params.get(key);
    if (value && value !== 'all') retentionSegments.set(key, value);
  }
  const observedTime = summary && summary.timedCompletions > 0;
  const trackedReach = report && (report.reach.sources.length > 0 || report.reach.searches.length > 0);
  const ctr = summary && summary.impressions > 0 && summary.attributedViews <= summary.impressions
    ? `${decimal.format(100 * summary.attributedViews / summary.impressions)}%` : '—';
  const recentMaximum = Math.max(1, ...(report?.recent.map(point => point.starts) ?? []));

  return <div className="studio-shell qf-navigation-layout">
    <WorkspaceSidebarSection title="Reports" order={10}><IconNavigation label="Analytics sections" selectedId={section}
      items={pages.map((page, index) => {
        const next = new URLSearchParams(params);
        next.set('tab', page.toLowerCase());
        const icons = [<Activity />, <ListChecks />, <Users />, <Clock3 />, <Users />, <Trophy />, <Activity />, <ListChecks />, <ListChecks />];
        return { id: page, label: page, to: `/studio?${next}`, icon: icons[index] };
      })} /></WorkspaceSidebarSection>
    <header className="studio-header">
      <div><h1>{section === 'Overview' ? 'Creator overview' : section === 'Advanced' ? 'Advanced reports' : section}</h1>
        <p>{report ? `${rangeLabel(report.range)} · UTC` : 'Creator analytics'}</p></div>
      <WorkspaceSidebarSection title="Report period" order={20}><div className="studio-toolbar">
        <div className="studio-presets" aria-label="Date presets">
          {[7, 28, 90].map(days => <button key={days} type="button"
            aria-pressed={report ? (Date.parse(report.range.to) - Date.parse(report.range.from)) / day + 1 === days : false}
            onClick={() => preset(days)}>{days} days</button>)}
        </div>
        <button type="button" className="studio-icon-button" title="Refresh report" aria-label="Refresh report"
          onClick={() => setRefresh(value => value + 1)} disabled={loading}><RefreshCw size={16} /></button>
      </div></WorkspaceSidebarSection>
    </header>
    {loading && !report && <p role="status" className="studio-empty">Loading analytics…</p>}
    {failure && <div className="studio-empty">
      <p role="alert">{failure}</p>
      <div className="studio-toolbar">
        <button type="button" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Try again</button>
        {filters && <button type="button" onClick={() => setParams({ tab: section.toLowerCase() })}>Clear filters</button>}
      </div>
    </div>}
    {report && summary && <div className="studio-content" aria-busy={loading}>
      {segmented && <p className="studio-history">Audience, device, and follower filters apply to recorded attempt activity.</p>}
      {source !== 'all' && <p className="studio-history">Traffic source · {trafficLabels[source]}</p>}
      {report.history && <p className="studio-history">Includes rebuilt attempt history from {rangeLabel(report.history)}.</p>}
      {section === 'Overview' && <>
        <div className="studio-stats">
          <Stat label="Quiz starts" value={summary.starts} icon={<Activity size={17} />} />
          <Stat label="Completions" value={summary.completions} icon={<ListChecks size={17} />} />
          <Stat label="Quiz answer accuracy" value={percentLabel(accuracyPercent(summary.correctAnswers, summary.gradedAnswers))}
            note={`${count.format(summary.gradedAnswers)} graded answers`} />
          <Stat label="Time spent" value={observedTime ? `${decimal.format(summary.seconds / 3600)} h` : '—'}
            note="Timed quiz completions" icon={<Clock3 size={17} />} />
          <Stat label="Known learners" value={report.audience?.known ?? '—'} note="Recorded signed-in quiz learners" icon={<Users size={17} />} />
        </div>
        <div className="studio-split">
          <Section title="Performance over time" action={metricSelect}><Trend report={report} metric={metric} /></Section>
          <div className="studio-stack">
            <Section title="Real-time activity">
              <p className="studio-datum">{count.format(report.recent.reduce((sum, row) => sum + row.starts, 0))}</p>
              <p className="studio-muted">Quiz starts in the last 48 hours</p>
              <div className="studio-mini-chart" aria-hidden="true">{report.recent.map(row =>
                <span key={row.time} title={`${row.time} · ${row.starts}`} style={{ height: `${row.starts / recentMaximum * 100}%` }} />,
              )}</div>
            </Section>
            <Section title="Period comparison">
              <p className="studio-muted">{rangeLabel(report.comparison)}</p>
              <p className="studio-datum">{metricLabel(metricValue(summary, metric), metric)} <small>vs {metricLabel(metricValue(report.previous, metric), metric)}</small></p>
              <p className="studio-muted">{metricLabels[metric]}</p>
            </Section>
          </div>
        </div>
        <Section title="Typical performance">
          {typical ? <>
            <DataTable name="Daily starts and completions compared with your history"
              columns={['Metric', 'Selected period', 'Previous 28 days']}
              rows={(['starts', 'completions'] as const).map(key => {
                const { current, historical } = typical;
                return [metricLabels[key], current ? pace.format(current[key]) : '—', pace.format(historical[key])];
              })} />
            <p className="studio-muted">
              Recorded daily averages. The baseline covers {rangeLabel(typical.range)} (UTC).
              {typical.current
                ? ` The selection uses ${count.format(typical.current.days)} full UTC days.`
                : ' The selected period has no full UTC days yet.'}
            </p>
          </> : <Empty>No quiz starts or completions were recorded in the 28 days before this selection.</Empty>}
        </Section>
        {retentionQuiz && <QuizRetentionOverview key={retentionQuiz.id} {...report.range}
          contentId={retentionQuiz.id} segments={retentionSegments.toString()} refresh={refresh} />}
        <Section title="Discovery">
          <div className="studio-stats">
            <Stat label="Explore impressions" value={report.hasReachTracking ? summary.impressions : '—'} />
            <Stat label="Explore views" value={report.hasReachTracking ? summary.attributedViews : '—'} />
            <Stat label="Impressions CTR" value={ctr} />
          </div>
        </Section>
      </>}

      {section === 'Content' && <>
        <div className="studio-stats">
          <Stat label="Quizzes published" value={report.publication ? summary.quizzesPublished : '—'} />
          <Stat label="Challenges published" value={report.publication ? summary.challengesPublished : '—'} icon={<Trophy size={17} />} />
          <Stat label="Ranked participations" value={summary.participants} />
          <Stat label="Ranked submissions" value={summary.submissions} />
        </div>
        {report.publication && report.publication.undated > 0 && <p className="studio-muted">
          {count.format(report.publication.undated)} catalog {report.publication.undated === 1 ? 'item has' : 'items have'} no recorded publication date.
        </p>}
        {report.catalogAvailable && !report.publication && (segmented || source !== 'all') && <p className="studio-muted">
          Publication counts are available with all audiences, devices, follower statuses, and traffic sources selected.
        </p>}
        <Section title="Content performance">
          <DataTable name="Content performance" columns={['Title', 'Format', 'Published (UTC)', 'Starts', 'Completions', 'Ranked submissions']} rows={report.items.map(item => {
            const next = new URLSearchParams(params);
            next.set('tab', 'engagement');
            next.set('contentId', item.id);
            return [<Link to={`/studio?${next}`}>{item.title}</Link>, item.format === 'quiz' ? 'Quiz' : 'Challenge',
              item.publishedAt?.slice(0, 10) ?? '—',
              count.format(item.starts), count.format(item.completions), count.format(item.submissions)];
          })} />
          {params.has('contentId') && <Link className="studio-text-link" to="/studio?tab=content">Show all content</Link>}
        </Section>
        <Section title="Audience and discovery by format"><MetricStatus items={[
          ['Learners by viewing behavior', 'See Audience. Use Advanced to select a format or individual quiz.'],
          ['New followers by content', 'Follower actions have no content attribution.'],
          ['Unique and shared-device reach', 'Guest and shared-device reach cannot be measured.'],
        ]} /></Section>
        {exploreAvailable && report.hasReachTracking && <Section title="From Explore impressions to quiz time">
          <div className="studio-stats">
            <Stat label="Impressions" value={summary.impressions} />
            <Stat label="Card opens" value={summary.attributedViews} />
            <Stat label="Impressions CTR" value={ctr} />
            <Stat label="Attributed starts" value={exploreAttempts?.starts ?? '—'} />
            <Stat label="Attributed completions" value={exploreAttempts?.completions ?? '—'} />
            <Stat label="Attributed quiz time" value={exploreAttempts?.timedCompletions
              ? `${decimal.format(exploreAttempts.seconds / 60)} min` : '—'} />
          </div>
          <p className="studio-muted">Quiz time comes from timed completions credited to an Explore open. Stages use their recorded dates.</p>
        </Section>}
      </>}

      {section === 'Reach' && <>
        <div className="studio-stats">
          <Stat label="Explore impressions" value={report.hasReachTracking ? summary.impressions : '—'} note="Signed-in Explore viewers" />
          <Stat label="Impressions CTR" value={ctr} note="Matched Explore card opens" />
          <Stat label="Explore views" value={report.hasReachTracking ? summary.attributedViews : '—'} />
          <Stat label="Known learners" value={report.audience?.known ?? '—'} />
        </div>
        <Section title="Traffic sources"><Breakdown name="Source" data={report.reach.sources} />
          {!trackedReach && <p className="studio-muted">{segmented
            ? 'Traffic source counts are available in reports for all audiences, devices, and follower statuses.'
            : 'No attributed visits were recorded in this range.'}</p>}
        </Section>
        <Section title="Attempts by traffic source">
          <DataTable name="Attempts by traffic source" columns={['Source', 'Starts', 'Completions', 'Quiz time']}
            rows={(report.traffic?.attempts ?? []).map(row => [
              trafficLabels[row.source], count.format(row.starts), count.format(row.completions),
              row.timedCompletions ? `${decimal.format(row.seconds / 60)} min` : '—',
            ])} />
        </Section>
      </>}

      {section === 'Engagement' && <>
        {!!params.get('contentId') && <p className="studio-history">Showing {report.items[0]?.title || 'selected content'}. <Link to="/studio?tab=engagement">Show all</Link></p>}
        <div className="studio-stats">
          <Stat label="Time spent" value={observedTime ? `${decimal.format(summary.seconds / 3600)} h` : '—'} />
          <Stat label="Average duration" value={observedTime ? `${decimal.format(summary.seconds / summary.timedCompletions / 60)} min` : '—'} note="Per timed quiz completion" />
          <Stat label="Completions" value={summary.completions} />
          <Stat label="Likes received" value={report.socialActivityAvailable ? summary.likesReceived : '—'} />
          <Stat label="Comments posted" value={report.socialActivityAvailable ? summary.commentsReceived : '—'} />
          <Stat label="Link shares" value={report.socialActivityAvailable ? summary.linkSharesRecorded : '—'} />
        </div>
        <Section title="Daily engagement">
          {report.socialActivityAvailable ? <>
            <DataTable name="Recorded engagement by UTC date"
              columns={['Date (UTC)', 'Likes received', 'Comments posted', 'Link shares']}
              rows={report.daily.filter(row => row.likesReceived || row.commentsReceived || row.linkSharesRecorded)
                .map(row => [row.date, count.format(row.likesReceived), count.format(row.commentsReceived),
                  count.format(row.linkSharesRecorded)])} />
            <p className="studio-muted">Shows audience actions on public content since tracking began. Like and link share counts are limited to one per person, item, and UTC day.</p>
          </> : <Empty>Daily engagement is available with all audiences, devices, follower statuses, and traffic sources selected.</Empty>}
        </Section>
        {selectedChallenge ? <ChallengePerformance key={selectedChallenge.id}
          {...report.range} contentId={selectedChallenge.id} refresh={refresh} />
          : retentionQuiz ? <QuestionRetention key={retentionQuiz.id} {...report.range} contentId={retentionQuiz.id}
          category={retentionQuiz.category} catalog={report.retentionCatalog} comparison={report.comparison}
          comparisonId={params.get('retentionCompare') ?? ''} onComparisonChange={id => {
            const next = new URLSearchParams(params);
            if (id) next.set('retentionCompare', id);
            else next.delete('retentionCompare');
            setParams(next, { replace: true });
          }}
          segments={retentionSegments.toString()} refresh={refresh} /> : <Section title="Question activity">
          {report.funnel.length ? <><DataTable name="Recorded question activity" columns={['Question', 'Reached', 'Answered', 'Reach']}
            rows={report.funnel.map(row => [row.question, row.reached, row.answered,
              `${decimal.format(100 * row.reached / report.questionSamples)}%`])} />
            <p className="studio-muted">Based on {count.format(report.questionSamples)} completions with recorded question activity.</p></> :
            <Empty>Choose a quiz from Content to view available question activity. Ranked challenge answers stay sealed.</Empty>}
        </Section>}
        <Section title="Engagement signals"><MetricStatus items={[
          ['Dislikes and like percentage', 'QuizFocus records likes.'],
          ['Remixes', 'Remix attribution is unavailable.'],
        ]} /></Section>
      </>}

      {section === 'Audience' && <>
        <div className="studio-stats">
          <Stat label="Known learners" value={report.audience?.known ?? '—'} note="Signed-in quiz activity in the selected period" />
          <Stat label="First recorded" value={report.audience?.firstRecorded ?? '—'} note="Based on available history" />
          <Stat label="Returning" value={report.audience?.returning ?? '—'} />
          <Stat label="Occasional" value={report.audience?.occasional ?? '—'} note="Returning learners seen in 1–5 months" />
          <Stat label="Regular" value={report.audience?.regular ?? '—'} note="Returning learners seen in 6+ months" />
          <Stat label="Followers" value={typeof auth.user?.followersCount === 'number' ? auth.user.followersCount : '—'} note="Current profile total" />
        </div>
        <Section title="When your learners are active">
          {report.audienceActivity ? <>
            <p className="studio-muted">Signed-in quiz starts from {rangeLabel(report.audienceActivity.range)} (UTC).</p>
            {report.audienceActivity.weekdays.length ? <div className="studio-split">
              <DataTable name="Quiz starts by day of week" columns={['Day of week', 'Starts']}
                rows={report.audienceActivity.weekdays.map(row => [row.label, count.format(row.count)])} />
              <DataTable name="Quiz starts by hour" columns={['Hour (UTC)', 'Starts']}
                rows={report.audienceActivity.hours.map(row => [row.label, count.format(row.count)])} />
            </div> : <Empty>No signed-in quiz starts were recorded in this 28-day window.</Empty>}
          </> : <Breakdown name="Hour (UTC)" data={report.audience?.activeHours ?? []} />}
        </Section>
        {!segmented && source === 'all' && <Section title="Quizzes bringing learners back">
          <DataTable name="Quiz audience growth" columns={['First quiz started', 'New learners', 'Returned']}
            rows={(report.audienceGrowth ?? []).map(row => [row.title, count.format(row.newLearners), count.format(row.returnedLearners)])} />
          <p className="studio-muted">
            Credits a learner’s first recorded start with you in the past year if it falls in this selection.
            A return is another quiz start with you on a later UTC day. A quiz appears when at least five learners return.
          </p>
        </Section>}
        {report.attemptSegments?.followers && <Section title="Quiz time by follower status">
          <FollowerActivity rows={report.attemptSegments.followers} />
        </Section>}
        <Section title="Audience breakdowns"><MetricStatus items={[
          ['Follower notifications', 'Per-creator notification preferences are unavailable.'],
          ['Age, gender, geography, and caption language', 'These dimensions are unavailable for reporting.'],
          ['Other creators and formats your audience uses', 'Cross-creator activity is private.'],
        ]} /></Section>
      </>}

      {section === 'Revenue' && <RevenueReport {...report.range} refresh={refresh} />}

      {section === 'Trends' && <>
        <Section title="Trending in your catalog">
          <DataTable name="Most started content" columns={['Content', 'Format', 'Quiz starts', 'Completions']}
            rows={report.items.filter(item => item.starts > 0).slice(0, 12).map(item =>
              [item.title, item.format === 'quiz' ? 'Quiz' : 'Challenge', item.starts, item.completions],
            )} />
        </Section>
        <PeerTrends to={report.range.to} refresh={refresh} />
        <Section title="Top searches · 28 days">
          {insightState === 'error' ? <Empty>Search demand could not load. Refresh to try again.</Empty> :
            <TopicDemand {...(insights ? { report: insights } : {})} loading={insightState === 'loading'} />}
        </Section>
        <Section title="What your learners searched for">
          {insightState === 'error' ? <Empty>Search demand could not load. Refresh to try again.</Empty> :
            <TopicDemand audience {...(insights ? { report: insights } : {})} loading={insightState === 'loading'} />}
        </Section>
        <Section title="Content gaps">
          <DataTable name="Topics with missing quiz results" columns={['Topic', 'Searches without quiz results']}
            rows={insightState === 'loaded' ? (insights?.topics ?? [])
              .filter(topic => topic.searchesWithoutResults !== null)
              .sort((a, b) => (b.searchesWithoutResults ?? 0) - (a.searchesWithoutResults ?? 0))
              .map(topic => [topic.topic, count.format(topic.searchesWithoutResults ?? 0)]) : []} />
        </Section>
      </>}

      {section === 'Research' && <>
        <Section title="Searches leading to your content">
          <DataTable name="Attributed search traffic" columns={['Topic', 'Quiz opens']}
            rows={report.reach.searches.map(row => [row.label, count.format(row.count)])} />
          <p className="studio-muted">A topic appears after at least five distinct signed-in viewers open your content from search.</p>
        </Section>
        <Section title="Platform search demand">
          {insightState === 'error' ? <Empty>Search demand could not load. Refresh to try again.</Empty> :
            <TopicDemand {...(insights ? { report: insights } : {})} loading={insightState === 'loading'} />}
        </Section>
        <Section title="Audience search demand">
          {insightState === 'error' ? <Empty>Search demand could not load. Refresh to try again.</Empty> :
            <TopicDemand audience {...(insights ? { report: insights } : {})} loading={insightState === 'loading'} />}
        </Section>
      </>}

      {section === 'Advanced' && <>
        <Section title="Report filters">
          <search><form className="studio-filters" aria-label="Report filters" method="get" action="/studio" key={filters} onSubmit={apply}>
            <input type="hidden" name="tab" value="advanced" />
            <label>From <input type="date" name="from" required defaultValue={report.range.from} /></label>
            <label>To <input type="date" name="to" required defaultValue={report.range.to} max={utc(Date.now())} /></label>
            <label>Compare from <input type="date" name="compareFrom" defaultValue={params.get('compareFrom') || ''} /></label>
            <label>Compare to <input type="date" name="compareTo" defaultValue={params.get('compareTo') || ''} max={utc(Date.now())} /></label>
            <label>Content format <select name="format" defaultValue={params.get('format') || 'all'}>
              <option value="all">All formats</option><option value="quiz">Quizzes</option><option value="challenge">Challenges</option>
            </select></label>
            <label>Content <select name="contentId" defaultValue={params.get('contentId') || ''}>
              <option value="">All content</option>{report.items.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select></label>
            <label>Audience <select name="audience" defaultValue={params.get('audience') || 'all'}>
              <option value="all">All audiences</option>
              {Object.entries(audienceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label>Device <select name="device" defaultValue={params.get('device') || 'all'}>
              <option value="all">All devices</option>
              {Object.entries(deviceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label>Traffic source <select name="source" defaultValue={params.get('source') || 'all'}>
              <option value="all">All sources</option>
              {Object.entries(trafficLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label>Follower status <select name="follower" defaultValue={params.get('follower') || 'all'}>
              <option value="all">All follower statuses</option>
              {Object.entries(followerLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <button type="submit" className="studio-primary">Apply filters</button>
          </form></search>
        </Section>
        <Section title="Compare periods" action={metricSelect}>
          <DataTable name="Period comparison" columns={['Metric', rangeLabel(report.range), rangeLabel(report.comparison)]}
            rows={metricEntries.map(([key, label]) => [label,
              metricLabel(metricValue(report.summary, key), key),
              metricLabel(metricValue(report.previous, key), key),
            ])} />
          <Trend report={report} metric={metric} />
        </Section>
        {report.attemptSegments && <Section title="Attempt breakdown">
          <div className="studio-split">
            <DataTable name="Attempts by audience" columns={['Audience', 'Starts', 'Completions']}
              rows={report.attemptSegments.audiences.map(row => [audienceLabels[row.segment], count.format(row.starts), count.format(row.completions)])} />
            <DataTable name="Attempts by device" columns={['Device', 'Starts', 'Completions']}
              rows={report.attemptSegments.devices.map(row => [deviceLabels[row.segment], count.format(row.starts), count.format(row.completions)])} />
          </div>
          <p className="studio-muted">Older activity can be unclassified or unattributed. Device categories use browser signals from each start or completion.</p>
        </Section>}
        {report.attemptSegments?.followers && <Section title="Follower breakdown">
          <FollowerActivity rows={report.attemptSegments.followers} />
        </Section>}
        <Section title="Saved reports" action={<span className="studio-muted">{saved.length} / 50</span>}>
          <form className="studio-save-form" onSubmit={save}>
            <label>Report name <input value={reportName} maxLength={80} required onChange={e => setReportName(e.target.value)} /></label>
            <button type="submit" disabled={saved.length >= 50}>Save report</button>
          </form>
          {notice && <p role="status" className="studio-muted">{notice}</p>}
          {saved.length ? <ul className="studio-saved">{saved.map((item, index) => <li key={`${item.name}-${index}`}>
            <button type="button" onClick={() => { setMetric(item.metric); setParams(item.query); }}>{item.name}</button>
            <button type="button" aria-label={`Remove ${item.name}`} onClick={() => updateSaved(saved.filter((_, i) => i !== index))}>Remove</button>
          </li>)}</ul> : <Empty>Save this range and metric to reopen the report on this device.</Empty>}
        </Section>
        <Section title="Data access">
          <p className="studio-muted">Download the daily rows for this selection or query them from the authenticated Analytics API.</p>
          <div className="studio-toolbar">
            <button type="button" onClick={() => download(report)}><ArrowDownToLine size={15} /> Download CSV</button>
            <code>GET /api/v1/analytics/studio</code><code>GET /api/v1/analytics/studio.csv</code>
          </div>
        </Section>
      </>}
    </div>}
  </div>;
}
