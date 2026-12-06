import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  CloudRain,
  Compass,
  Droplets,
  ExternalLink,
  FileSearch,
  Globe,
  HelpCircle,
  History,
  Link2,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Newspaper,
  Play,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wind,
  X,
  XCircle,
  Youtube,
} from 'lucide-react';
import type {
  ResearchEngine,
  ResearchEngineState,
} from '../core/ResearchEngine';
import type {
  FactCheckVerdict,
  NewsCategory,
  ResearchCitation,
  ResearchModeTab,
  SummaryLength,
} from '../shared/types';

interface ResearchModalProps {
  isOpen: boolean;
  researchEngine: ResearchEngine;
  onClose: () => void;
}

const TABS: Array<{ id: ResearchModeTab; label: string }> = [
  { id: 'search', label: 'Web Search' },
  { id: 'news', label: 'News' },
  { id: 'weather', label: 'Weather' },
  { id: 'knowledge', label: 'Wiki & YouTube' },
  { id: 'summarize', label: 'Summarize & Nav' },
  { id: 'research', label: 'Research & Check' },
  { id: 'history', label: 'History' },
];

const NEWS_CATEGORIES: Array<{ id: NewsCategory; label: string }> = [
  { id: 'breaking', label: 'Breaking' },
  { id: 'technology', label: 'Technology' },
  { id: 'world', label: 'World' },
  { id: 'science', label: 'Science' },
  { id: 'business', label: 'Business' },
];

const SUMMARY_LENGTHS: Array<{ id: SummaryLength; label: string }> = [
  { id: 'short', label: 'Short' },
  { id: 'medium', label: 'Medium' },
  { id: 'detailed', label: 'Detailed' },
];

function FaviconBadge({
  url,
  domain,
}: {
  url: string | null;
  domain: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!url || failed) {
    return (
      <span
        aria-hidden="true"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-slate-400"
      >
        <Globe className="h-3 w-3" />
      </span>
    );
  }

  return (
    <img
      src={url}
      alt={domain}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-5 w-5 shrink-0 rounded-md border border-white/10 bg-white/5 object-cover"
    />
  );
}

function CitationRow({ citation }: { citation: ResearchCitation }) {
  return (
    <a
      href={citation.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex items-start gap-3 rounded-xl border border-white/10 bg-[#0b1120] p-3.5 transition-colors hover:border-cyan-400/35 hover:bg-[#10182b]"
    >
      <div className="mt-0.5">
        <FaviconBadge url={citation.faviconUrl} domain={citation.domain} />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium text-slate-100 group-hover:text-cyan-200">
            {citation.title}
          </p>
          <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-cyan-300" />
        </div>
        <p className="font-mono-tabular text-xs text-slate-400">
          {citation.domain}
          {citation.publishedAt ? ` · ${citation.publishedAt.slice(0, 10)}` : ''}
          {citation.freshnessLabel && citation.freshnessLabel !== 'unknown'
            ? ` · ${citation.freshnessLabel === 'current' ? 'Current' : 'Older reference'}`
            : ''}
        </p>
        {citation.snippet && (
          <p className="line-clamp-2 text-xs leading-relaxed text-slate-300/90">
            {citation.snippet}
          </p>
        )}
      </div>
    </a>
  );
}

function VerdictBadge({ verdict }: { verdict: FactCheckVerdict }) {
  if (verdict === 'Supported') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-200">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
        Supported
      </span>
    );
  }
  if (verdict === 'Contradicted') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-200">
        <XCircle className="h-3.5 w-3.5 text-rose-300" />
        Contradicted
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-200">
      <HelpCircle className="h-3.5 w-3.5 text-amber-300" />
      Unverified
    </span>
  );
}

export function ResearchModal({
  isOpen,
  researchEngine,
  onClose,
}: ResearchModalProps) {
  const [state, setState] = useState<ResearchEngineState>(() =>
    researchEngine.getState(),
  );

  // Inputs per mode
  const [webQuery, setWebQuery] = useState('');
  const [newsCategory, setNewsCategory] = useState<NewsCategory>('breaking');
  const [newsQuery, setNewsQuery] = useState('');
  const [weatherCity, setWeatherCity] = useState('');
  const [wikiQuery, setWikiQuery] = useState('');
  const [wikiSimple, setWikiSimple] = useState(true);
  const [youtubeQuery, setYoutubeQuery] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [siteLength, setSiteLength] = useState<SummaryLength>('medium');
  const [siteFocusQuery, setSiteFocusQuery] = useState('');
  const [researchInput, setResearchInput] = useState('');
  const [factClaimInput, setFactClaimInput] = useState('');
  const [listeningField, setListeningField] = useState<string | null>(null);
  const [voiceMessage, setVoiceMessage] = useState<string | null>(null);

  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const newsBootstrappedRef = useRef(false);

  useEffect(() => {
    return researchEngine.subscribe(setState);
  }, [researchEngine]);

  useEffect(() => {
    if (!isOpen) {
      recognitionRef.current?.stop();
      setListeningField(null);
      return;
    }
    void researchEngine.refreshHistory();
  }, [isOpen, researchEngine]);

  useEffect(() => {
    if (
      isOpen &&
      state.activeTab === 'news' &&
      !state.newsFeed &&
      !state.isLoading &&
      !newsBootstrappedRef.current
    ) {
      newsBootstrappedRef.current = true;
      void researchEngine.fetchNews(newsCategory, '');
    }
  }, [
    isOpen,
    state.activeTab,
    state.newsFeed,
    state.isLoading,
    newsCategory,
    researchEngine,
  ]);

  if (!isOpen) return null;

  const startVoiceDictation = (
    fieldId: string,
    onResult: (transcript: string) => void,
  ) => {
    setVoiceMessage(null);
    if (listeningField === fieldId) {
      recognitionRef.current?.stop();
      setListeningField(null);
      return;
    }

    type SpeechRecognitionCtor = new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: ((ev: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceMessage(
        'Browser speech dictation is unavailable here. Use the live ULTRON voice call or type your query.',
      );
      return;
    }

    try {
      recognitionRef.current?.stop();
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim() ?? '';
        if (transcript) {
          onResult(transcript);
        }
      };
      rec.onerror = (ev) => {
        setVoiceMessage(
          ev.error === 'not-allowed'
            ? 'Microphone permission was declined for voice search input.'
            : 'Voice dictation could not capture speech. Please try again.',
        );
        setListeningField(null);
      };
      rec.onend = () => {
        setListeningField(null);
      };
      recognitionRef.current = rec;
      setListeningField(fieldId);
      rec.start();
    } catch {
      setListeningField(null);
      setVoiceMessage('Could not start microphone dictation in this browser.');
    }
  };

  const handleWebSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!webQuery.trim()) return;
    await researchEngine.searchWeb(webQuery.trim()).catch(() => {});
  };

  const handleNewsFetch = async (cat: NewsCategory, q = newsQuery) => {
    setNewsCategory(cat);
    await researchEngine.fetchNews(cat, q.trim()).catch(() => {});
  };

  const handleWeatherSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await researchEngine
      .getWeather({ location: weatherCity.trim() })
      .catch(() => {});
  };

  const handleWikiSubmit = async (e: FormEvent, overrideQuery?: string) => {
    e.preventDefault();
    const target = (overrideQuery ?? wikiQuery).trim();
    if (!target) return;
    if (overrideQuery) setWikiQuery(overrideQuery);
    await researchEngine.searchWikipedia(target, wikiSimple).catch(() => {});
  };

  const handleYouTubeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!youtubeQuery.trim()) return;
    await researchEngine.searchYouTube(youtubeQuery.trim()).catch(() => {});
  };

  const handleSummarizeSubmit = async (e: FormEvent, overrideUrl?: string) => {
    e.preventDefault();
    const target = (overrideUrl ?? siteUrl).trim();
    if (!target) return;
    if (overrideUrl) setSiteUrl(overrideUrl);
    await researchEngine
      .summarizeWebsite({
        url: target,
        length: siteLength,
        focusQuery: siteFocusQuery.trim(),
      })
      .catch(() => {});
  };

  const handleDeepResearchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!researchInput.trim()) return;
    await researchEngine.runDeepResearch(researchInput.trim()).catch(() => {});
  };

  const handleFactCheckSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!factClaimInput.trim()) return;
    await researchEngine.factCheckClaim(factClaimInput.trim()).catch(() => {});
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ULTRON Internet and Research Center"
      data-testid="research-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 backdrop-blur-md sm:p-5"
    >
      <div className="flex h-[92dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#070b14] text-slate-100 shadow-2xl">
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#0a0f1c] px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300">
              <Globe className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display truncate text-base font-semibold tracking-wide text-slate-100 sm:text-lg">
                ULTRON Internet &amp; Research Center
              </h2>
              <p className="truncate text-xs text-slate-400">
                Live Web Search · News · Weather · Wikipedia · YouTube · Deep Research &amp; Fact Check
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close internet research"
            className="flex min-h-[40px] min-w-[40px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Tab Navigation */}
        <nav
          aria-label="Research tabs"
          className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-[#090e1a] px-4 py-2.5 sm:px-6"
        >
          {TABS.map((tab) => {
            const active = state.activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => researchEngine.setTab(tab.id)}
                className={`min-h-[38px] shrink-0 cursor-pointer rounded-xl border px-3.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Status / Error Banners */}
        {(state.isLoading || state.error || voiceMessage) && (
          <div className="shrink-0 space-y-2 border-b border-white/10 bg-[#0a101d] px-4 py-2.5 sm:px-6">
            {state.isLoading && (
              <div className="flex items-center gap-2.5 text-xs font-medium text-cyan-200">
                <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                <span>{state.loadingLabel ?? 'Researching live sources...'}</span>
              </div>
            )}
            {state.error && (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-xl border border-rose-400/30 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-100"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  <span>{state.error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => researchEngine.clearError()}
                  className="shrink-0 cursor-pointer text-rose-200 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            )}
            {voiceMessage && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-950/40 px-3.5 py-2 text-xs text-amber-100">
                <span>{voiceMessage}</span>
                <button
                  type="button"
                  onClick={() => setVoiceMessage(null)}
                  className="cursor-pointer text-amber-200 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}

        {/* Main Scrollable Content Area */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {/* ============================================================== */}
          {/* TAB 1: LIVE WEB SEARCH                                         */}
          {/* ============================================================== */}
          {state.activeTab === 'search' && (
            <div className="mx-auto max-w-4xl space-y-5">
              <form
                onSubmit={(e) => void handleWebSearch(e)}
                className="flex flex-col gap-2.5 sm:flex-row"
              >
                <div className="relative flex flex-1 items-center">
                  <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={webQuery}
                    onChange={(e) => setWebQuery(e.target.value)}
                    placeholder="Ask ULTRON to search the live internet (e.g., latest AI breakthroughs)..."
                    aria-label="Live internet search query"
                    className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#0d1424] py-2 pr-12 pl-10 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      startVoiceDictation('web', (text) => {
                        setWebQuery(text);
                        void researchEngine.searchWeb(text).catch(() => {});
                      })
                    }
                    aria-label="Voice search input"
                    className={`absolute right-2 flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors ${
                      listeningField === 'web'
                        ? 'bg-rose-500/25 text-rose-200'
                        : 'text-slate-400 hover:bg-white/10 hover:text-cyan-200'
                    }`}
                  >
                    {listeningField === 'web' ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={state.isLoading}
                  className="min-h-[44px] cursor-pointer rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-5 text-sm font-medium text-cyan-100 transition-colors hover:bg-cyan-500/30 disabled:opacity-50"
                >
                  Search Live Web
                </button>
              </form>

              {!state.searchResult && !state.isLoading && (
                <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-6 text-center space-y-4">
                  <Globe className="mx-auto h-8 w-8 text-cyan-300/80" />
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Real-Time Multi-Source Web Search
                    </h3>
                    <p className="text-xs text-slate-400">
                      Retrieves live internet data with verified source links, website favicons, publication dates, and freshness checks.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    {[
                      'Latest AI technology news',
                      'Node.js 22 release features',
                      'James Webb Space Telescope discoveries',
                    ].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => {
                          setWebQuery(sample);
                          void researchEngine.searchWeb(sample).catch(() => {});
                        }}
                        className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-400/35 hover:text-white"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {state.searchResult && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-cyan-400/25 bg-[#0b1222] p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                      <span className="text-xs font-semibold tracking-wide text-cyan-300 uppercase">
                        Grounded Synthesis
                      </span>
                      <span className="font-mono-tabular text-xs text-slate-400">
                        {state.searchResult.providerNote}
                        {state.searchResult.cached ? ' · Cached' : ''}
                      </span>
                    </div>
                    <p className="whitespace-pre-line text-sm leading-relaxed text-slate-100">
                      {state.searchResult.answer}
                    </p>
                    <p className="text-xs text-slate-400">
                      {state.searchResult.freshnessSummary}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                      Cited Sources ({state.searchResult.citations.length})
                    </h3>
                    <div className="grid gap-3 md:grid-cols-2">
                      {state.searchResult.citations.map((c) => (
                        <CitationRow key={c.url} citation={c} />
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: LATEST NEWS SYSTEM                                      */}
          {/* ============================================================== */}
          {state.activeTab === 'news' && (
            <div className="mx-auto max-w-5xl space-y-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  {NEWS_CATEGORIES.map((cat) => {
                    const active = newsCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => void handleNewsFetch(cat.id)}
                        className={`min-h-[38px] cursor-pointer rounded-xl border px-3.5 text-xs font-medium transition-colors ${
                          active
                            ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                            : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleNewsFetch(newsCategory, newsQuery);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={newsQuery}
                    onChange={(e) => setNewsQuery(e.target.value)}
                    placeholder="Filter news topic..."
                    aria-label="News topic filter"
                    className="min-h-[40px] w-full rounded-xl border border-white/15 bg-[#0d1424] px-3.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none sm:w-56"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                  >
                    Filter
                  </button>
                </form>
              </div>

              {state.newsFeed?.briefing && (
                <div className="rounded-2xl border border-cyan-400/25 bg-[#0b1222] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
                    <Newspaper className="h-4 w-4" />
                    <span>Live Briefing</span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-200">
                    {state.newsFeed.briefing}
                  </p>
                </div>
              )}

              {state.newsFeed && (
                <div className="grid gap-3 md:grid-cols-2">
                  {state.newsFeed.articles.map((article) => (
                    <a
                      key={article.id}
                      href={article.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1120] p-4 transition-colors hover:border-cyan-400/35 hover:bg-[#10182b]"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <FaviconBadge
                              url={article.faviconUrl}
                              domain={article.domain}
                            />
                            <span className="truncate text-xs font-medium text-slate-300">
                              {article.sourceName}
                            </span>
                          </div>
                          {article.isBreakingFresh ? (
                            <span className="shrink-0 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
                              Breaking · {article.ageLabel}
                            </span>
                          ) : (
                            <span className="font-mono-tabular shrink-0 text-[11px] text-slate-400">
                              Older · {article.ageLabel}
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm font-semibold leading-snug text-slate-100 group-hover:text-cyan-200">
                          {article.title}
                        </h4>
                        {article.summary && (
                          <p className="line-clamp-2 text-xs leading-relaxed text-slate-400">
                            {article.summary}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-mono-tabular">
                          {article.publishedAt
                            ? article.publishedAt.slice(0, 10)
                            : 'Date unknown'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-cyan-300/90">
                          Read story
                          <ExternalLink className="h-3 w-3" />
                        </span>
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3: LIVE WEATHER INFORMATION                                */}
          {/* ============================================================== */}
          {state.activeTab === 'weather' && (
            <div className="mx-auto max-w-4xl space-y-5">
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <form
                  onSubmit={(e) => void handleWeatherSubmit(e)}
                  className="flex flex-1 gap-2"
                >
                  <input
                    type="text"
                    value={weatherCity}
                    onChange={(e) => setWeatherCity(e.target.value)}
                    placeholder="Enter city name (e.g., Dhaka, London, Tokyo)..."
                    aria-label="Weather city name"
                    className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-[#0d1424] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[44px] cursor-pointer rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-4 text-sm font-medium text-cyan-100 hover:bg-cyan-500/30"
                  >
                    Check Weather
                  </button>
                </form>
                <button
                  type="button"
                  onClick={() =>
                    void researchEngine
                      .requestBrowserGeolocationWeather()
                      .catch(() => {})
                  }
                  className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 text-xs font-medium text-emerald-100 hover:bg-emerald-500/25"
                >
                  <MapPin className="h-4 w-4 text-emerald-300" />
                  Use My Location
                </button>
              </div>

              {(state.requiresLocationPrompt || !state.weather) &&
                !state.isLoading && (
                  <div className="rounded-2xl border border-amber-400/25 bg-[#0b1120] p-5 space-y-3">
                    <div className="flex items-start gap-3">
                      <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-slate-100">
                          Location Permission or City Needed
                        </h3>
                        <p className="text-xs leading-relaxed text-slate-300">
                          Allow browser location access using “Use My Location” or type any city above to load real-time temperature, humidity, wind, and 7-day forecasts.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

              {state.weather && (
                <div className="space-y-5">
                  <div className="grid gap-4 rounded-2xl border border-cyan-400/25 bg-[#0b1222] p-5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-cyan-300">
                        {state.weather.locationLabel}
                      </p>
                      <div className="flex items-baseline gap-3">
                        <span className="font-mono-tabular text-4xl font-semibold text-white">
                          {state.weather.temperatureC}°C
                        </span>
                        <span className="text-sm text-slate-300">
                          {state.weather.condition}
                        </span>
                      </div>
                      <p className="font-mono-tabular text-xs text-slate-400">
                        Feels like {state.weather.apparentTemperatureC}°C ·{' '}
                        {state.weather.timezone}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 self-center">
                      <div className="rounded-xl border border-white/10 bg-[#0d1527] p-3">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <Droplets className="h-3.5 w-3.5 text-sky-300" />
                          Humidity
                        </div>
                        <p className="font-mono-tabular mt-1 text-base font-semibold text-slate-100">
                          {state.weather.humidityPercent}%
                        </p>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-[#0d1527] p-3">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <Wind className="h-3.5 w-3.5 text-cyan-300" />
                          Wind
                        </div>
                        <p className="font-mono-tabular mt-1 text-base font-semibold text-slate-100">
                          {state.weather.windSpeedKmh} km/h
                        </p>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-[#0d1527] p-3">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <CloudRain className="h-3.5 w-3.5 text-indigo-300" />
                          Precip
                        </div>
                        <p className="font-mono-tabular mt-1 text-base font-semibold text-slate-100">
                          {state.weather.precipitationMm} mm
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Hourly Forecast */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                      Hourly Forecast
                    </h3>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {state.weather.hourly.slice(0, 6).map((hr) => (
                        <div
                          key={hr.time}
                          className="rounded-xl border border-white/10 bg-[#0b1120] p-2.5 text-center"
                        >
                          <p className="font-mono-tabular text-[11px] text-slate-400">
                            {hr.time}
                          </p>
                          <p className="font-mono-tabular mt-1 text-sm font-semibold text-slate-100">
                            {hr.temperatureC}°C
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-400">
                            {hr.precipitationProbability}% rain
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 7-Day Forecast */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                      7-Day Forecast
                    </h3>
                    <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#0b1120]">
                      {state.weather.daily.map((day) => (
                        <div
                          key={day.date}
                          className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                        >
                          <span className="font-mono-tabular w-24 font-medium text-slate-200">
                            {day.weekday} · {day.date.slice(5)}
                          </span>
                          <span className="flex-1 truncate text-slate-300">
                            {day.condition}
                          </span>
                          <span className="font-mono-tabular text-sky-300">
                            {day.precipitationProbabilityMax}%
                          </span>
                          <span className="font-mono-tabular w-24 text-right font-semibold text-slate-100">
                            {day.tempMinC}° / {day.tempMaxC}°C
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 4: WIKIPEDIA & YOUTUBE SEARCH                              */}
          {/* ============================================================== */}
          {state.activeTab === 'knowledge' && (
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Wikipedia Panel */}
              <section className="space-y-4 rounded-2xl border border-white/10 bg-[#0b1120] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-sky-300" />
                    <h3 className="text-sm font-semibold text-slate-100">
                      Wikipedia Knowledge Search
                    </h3>
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={wikiSimple}
                      onChange={(e) => setWikiSimple(e.target.checked)}
                      className="accent-cyan-400"
                    />
                    Explain simply
                  </label>
                </div>

                <form
                  onSubmit={(e) => void handleWikiSubmit(e)}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={wikiQuery}
                    onChange={(e) => setWikiQuery(e.target.value)}
                    placeholder="Search Wikipedia (EN or বাংলা)..."
                    aria-label="Wikipedia search query"
                    className="min-h-[42px] flex-1 rounded-xl border border-white/15 bg-[#0e1628] px-3.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[42px] cursor-pointer rounded-xl border border-sky-400/40 bg-sky-500/20 px-4 text-xs font-medium text-sky-100 hover:bg-sky-500/30"
                  >
                    Lookup
                  </button>
                </form>

                {state.wikipedia && (
                  <div className="space-y-3 border-t border-white/10 pt-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-[11px] font-medium text-sky-300">
                          Source: {state.wikipedia.sourceAttribution}
                        </span>
                        <h4 className="text-base font-semibold text-white">
                          {state.wikipedia.title}
                        </h4>
                      </div>
                      <a
                        href={state.wikipedia.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-cyan-200 hover:bg-white/10"
                      >
                        Article
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>

                    {state.wikipedia.simpleExplanation && (
                      <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 p-3 space-y-1">
                        <p className="text-[11px] font-semibold text-sky-200 uppercase">
                          Simple Explanation
                        </p>
                        <p className="text-xs leading-relaxed text-slate-100">
                          {state.wikipedia.simpleExplanation}
                        </p>
                      </div>
                    )}

                    <p className="text-xs leading-relaxed text-slate-300">
                      {state.wikipedia.summary}
                    </p>

                    {state.wikipedia.relatedMatches.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[11px] font-semibold text-slate-400 uppercase">
                          Related Wikipedia Topics
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {state.wikipedia.relatedMatches.map((m) => (
                            <button
                              key={m.title}
                              type="button"
                              onClick={(e) => void handleWikiSubmit(e, m.title)}
                              className="cursor-pointer rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-slate-300 hover:border-sky-400/40 hover:text-white"
                            >
                              {m.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* YouTube Panel */}
              <section className="space-y-4 rounded-2xl border border-white/10 bg-[#0b1120] p-4 sm:p-5">
                <div className="flex items-center gap-2">
                  <Youtube className="h-4 w-4 text-rose-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    YouTube Video &amp; Tutorial Search
                  </h3>
                </div>

                <form
                  onSubmit={(e) => void handleYouTubeSubmit(e)}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={youtubeQuery}
                    onChange={(e) => setYoutubeQuery(e.target.value)}
                    placeholder="Find tutorials or videos (e.g., React tutorials)..."
                    aria-label="YouTube search query"
                    className="min-h-[42px] flex-1 rounded-xl border border-white/15 bg-[#0e1628] px-3.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[42px] cursor-pointer rounded-xl border border-rose-400/40 bg-rose-500/20 px-4 text-xs font-medium text-rose-100 hover:bg-rose-500/30"
                  >
                    Find Videos
                  </button>
                </form>

                {state.youtube && (
                  <div className="space-y-2.5 border-t border-white/10 pt-3">
                    {state.youtube.videos.map((v) => (
                      <a
                        key={v.id}
                        href={v.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex items-start gap-3 rounded-xl border border-white/10 bg-[#0e1526] p-2.5 transition-colors hover:border-rose-400/40 hover:bg-[#131c31]"
                      >
                        <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#090e1a]">
                          <img
                            src={v.thumbnailUrl}
                            alt={v.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute right-1 bottom-1 flex h-5 w-5 items-center justify-center rounded-md bg-black/75 text-white">
                            <Play className="h-3 w-3" />
                          </span>
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="line-clamp-2 text-xs font-semibold text-slate-100 group-hover:text-rose-200">
                            {v.title}
                          </p>
                          <p className="font-mono-tabular text-[11px] text-slate-400">
                            {v.channelTitle}
                            {v.durationLabel ? ` · ${v.durationLabel}` : ''}
                            {v.publishedLabel ? ` · ${v.publishedLabel}` : ''}
                          </p>
                        </div>
                      </a>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 5: WEBSITE SUMMARIZATION & SAFE NAVIGATION                 */}
          {/* ============================================================== */}
          {state.activeTab === 'summarize' && (
            <div className="mx-auto max-w-4xl space-y-5">
              <form
                onSubmit={(e) => void handleSummarizeSubmit(e)}
                className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1120] p-4"
              >
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={siteUrl}
                    onChange={(e) => setSiteUrl(e.target.value)}
                    placeholder="https://example.com/article"
                    aria-label="Website URL to summarize"
                    className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-[#0e1628] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={state.isLoading}
                    className="min-h-[44px] cursor-pointer rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-5 text-sm font-medium text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                  >
                    Read &amp; Summarize
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-slate-400">Length:</span>
                    {SUMMARY_LENGTHS.map((len) => (
                      <button
                        key={len.id}
                        type="button"
                        onClick={() => setSiteLength(len.id)}
                        className={`min-h-[32px] cursor-pointer rounded-lg border px-2.5 text-xs ${
                          siteLength === len.id
                            ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-100'
                            : 'border-white/10 bg-white/[0.03] text-slate-300'
                        }`}
                      >
                        {len.label}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    value={siteFocusQuery}
                    onChange={(e) => setSiteFocusQuery(e.target.value)}
                    placeholder="Optional: search within site..."
                    aria-label="Search within website"
                    className="min-h-[36px] w-full rounded-lg border border-white/10 bg-[#0e1628] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/50 focus:outline-none sm:w-64"
                  />
                </div>
              </form>

              {state.websiteSummary && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-white/10 bg-[#0b1222] p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
                      <div className="flex items-start gap-2.5">
                        <FaviconBadge
                          url={state.websiteSummary.faviconUrl}
                          domain={state.websiteSummary.domain}
                        />
                        <div>
                          <h3 className="text-base font-semibold text-white">
                            {state.websiteSummary.title}
                          </h3>
                          <p className="font-mono-tabular text-xs text-slate-400">
                            {state.websiteSummary.domain}
                            {state.websiteSummary.publishedAt
                              ? ` · Published ${state.websiteSummary.publishedAt.slice(0, 10)}`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <a
                        href={state.websiteSummary.finalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-white/10"
                      >
                        Open Site
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>

                    {state.websiteSummary.accessRestricted && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-950/40 p-3 text-xs text-amber-100">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                        <span>{state.websiteSummary.restrictionReason}</span>
                      </div>
                    )}

                    <p className="text-sm leading-relaxed text-slate-200">
                      {state.websiteSummary.overview}
                    </p>

                    {state.websiteSummary.keyPoints.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <h4 className="text-xs font-semibold text-cyan-300 uppercase">
                          Key Points
                        </h4>
                        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-200">
                          {state.websiteSummary.keyPoints.map((pt, i) => (
                            <li key={i}>{pt}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {state.websiteSummary.difficultConceptsExplained.length > 0 && (
                      <div className="space-y-1.5 rounded-xl border border-sky-400/20 bg-sky-500/10 p-3">
                        <h4 className="text-xs font-semibold text-sky-200 uppercase">
                          Difficult Concepts Explained
                        </h4>
                        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-200">
                          {state.websiteSummary.difficultConceptsExplained.map(
                            (c, i) => (
                              <li key={i}>{c}</li>
                            ),
                          )}
                        </ul>
                      </div>
                    )}

                    {(state.websiteSummary.factsAndDates.length > 0 ||
                      state.websiteSummary.opinionsNoted.length > 0) && (
                      <div className="grid gap-3 pt-1 sm:grid-cols-2">
                        <div className="rounded-xl border border-white/10 bg-[#0d1527] p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-emerald-300 uppercase">
                            Facts &amp; Dates
                          </p>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                            {state.websiteSummary.factsAndDates.map((f, i) => (
                              <li key={i}>{f}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-[#0d1527] p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-amber-300 uppercase">
                            Opinions Noted
                          </p>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                            {state.websiteSummary.opinionsNoted.map((o, i) => (
                              <li key={i}>{o}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                  </div>

                  {state.websiteSummary.requiresPermissionForForms && (
                    <div className="flex items-start gap-3 rounded-2xl border border-amber-400/35 bg-amber-950/35 p-4 text-xs text-amber-100">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                      <div className="space-y-1">
                        <p className="font-semibold">
                          Interactive Forms Detected (
                          {state.websiteSummary.formsDetected.length})
                        </p>
                        <p className="text-amber-100/90">
                          ULTRON never submits website forms or performs account actions automatically without your explicit permission. Open the page directly in your browser to interact with forms safely.
                        </p>
                      </div>
                    </div>
                  )}

                  {state.websiteSummary.internalLinks.length > 0 && (
                    <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4 space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                        <Link2 className="h-4 w-4 text-cyan-300" />
                        <span>
                          Accessible Page Navigation Links (
                          {state.websiteSummary.internalLinks.length})
                        </span>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {state.websiteSummary.internalLinks.map((lnk) => (
                          <div
                            key={lnk.url}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0e1526] px-3 py-2 text-xs"
                          >
                            <span className="truncate text-slate-200">
                              {lnk.text}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(e) =>
                                  void handleSummarizeSubmit(e, lnk.url)
                                }
                                className="cursor-pointer rounded-md border border-cyan-400/30 bg-cyan-500/15 px-2 py-1 text-[11px] text-cyan-200 hover:bg-cyan-500/25"
                              >
                                Read
                              </button>
                              <a
                                href={lnk.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open ${lnk.text}`}
                                className="text-slate-400 hover:text-white"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 6: DEEP RESEARCH & FACT CHECKING                           */}
          {/* ============================================================== */}
          {state.activeTab === 'research' && (
            <div className="mx-auto max-w-4xl space-y-5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => researchEngine.setResearchSubTab('research')}
                  className={`flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-xs font-medium ${
                    state.researchModeSubTab === 'research'
                      ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <FileSearch className="h-3.5 w-3.5" />
                  Deep Research Assistant
                </button>
                <button
                  type="button"
                  onClick={() => researchEngine.setResearchSubTab('fact_check')}
                  className={`flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-xs font-medium ${
                    state.researchModeSubTab === 'fact_check'
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Fact Checker
                </button>
              </div>

              {state.researchModeSubTab === 'research' ? (
                <div className="space-y-4">
                  <form
                    onSubmit={(e) => void handleDeepResearchSubmit(e)}
                    className="flex flex-col gap-2 sm:flex-row"
                  >
                    <input
                      type="text"
                      value={researchInput}
                      onChange={(e) => setResearchInput(e.target.value)}
                      placeholder="Enter a complex topic to cross-check across Web, News, and Wikipedia..."
                      aria-label="Deep research topic"
                      className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-[#0d1424] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={state.isLoading}
                      className="min-h-[44px] cursor-pointer rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-5 text-sm font-medium text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                    >
                      Synthesize Report
                    </button>
                  </form>

                  {state.deepResearch && (
                    <div className="space-y-4">
                      <div className="rounded-2xl border border-cyan-400/25 bg-[#0b1222] p-5 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300 uppercase">
                          <Compass className="h-4 w-4" />
                          <span>Executive Synthesis</span>
                        </div>
                        <p className="text-sm leading-relaxed text-slate-100">
                          {state.deepResearch.executiveSummary}
                        </p>
                      </div>

                      <div className="grid gap-3 md:grid-cols-2">
                        {state.deepResearch.sections.map((sec, idx) => (
                          <div
                            key={idx}
                            className="rounded-2xl border border-white/10 bg-[#0b1120] p-4 space-y-2"
                          >
                            <h4 className="text-sm font-semibold text-white">
                              {sec.heading}
                            </h4>
                            <p className="text-xs leading-relaxed text-slate-300">
                              {sec.summary}
                            </p>
                            {sec.keyFacts.length > 0 && (
                              <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                                {sec.keyFacts.map((kf, kIdx) => (
                                  <li key={kIdx}>{kf}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="rounded-2xl border border-emerald-400/20 bg-[#0b1220] p-4 space-y-1.5">
                          <h4 className="text-xs font-semibold text-emerald-300 uppercase">
                            Where Sources Agree
                          </h4>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-200">
                            {state.deepResearch.agreements.map((a, i) => (
                              <li key={i}>{a}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-2xl border border-amber-400/20 bg-[#0b1220] p-4 space-y-1.5">
                          <h4 className="text-xs font-semibold text-amber-300 uppercase">
                            Disagreements &amp; Missing Info
                          </h4>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-200">
                            {state.deepResearch.disagreements.map((d, i) => (
                              <li key={`d-${i}`}>{d}</li>
                            ))}
                            {state.deepResearch.missingOrUncertain.map((m, i) => (
                              <li key={`m-${i}`} className="text-amber-200/90">
                                Gap: {m}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="grid gap-3 md:grid-cols-3">
                        <div className="rounded-xl border border-white/10 bg-[#0b1120] p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-emerald-300 uppercase">
                            Verified Facts
                          </p>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                            {state.deepResearch.factsVsOpinions.verifiedFacts.map(
                              (item, i) => (
                                <li key={i}>{item}</li>
                              ),
                            )}
                          </ul>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-[#0b1120] p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-sky-300 uppercase">
                            Opinions &amp; Analysis
                          </p>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                            {state.deepResearch.factsVsOpinions.opinionsAndInterpretations.map(
                              (item, i) => (
                                <li key={i}>{item}</li>
                              ),
                            )}
                          </ul>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-[#0b1120] p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-amber-300 uppercase">
                            Assumptions / Gaps
                          </p>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                            {state.deepResearch.factsVsOpinions.assumptionsOrGaps.map(
                              (item, i) => (
                                <li key={i}>{item}</li>
                              ),
                            )}
                          </ul>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold text-slate-400 uppercase">
                          Verified Citations ({state.deepResearch.citations.length})
                        </h4>
                        <div className="grid gap-2.5 md:grid-cols-2">
                          {state.deepResearch.citations.map((c) => (
                            <CitationRow key={c.url} citation={c} />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <form
                    onSubmit={(e) => void handleFactCheckSubmit(e)}
                    className="flex flex-col gap-2 sm:flex-row"
                  >
                    <input
                      type="text"
                      value={factClaimInput}
                      onChange={(e) => setFactClaimInput(e.target.value)}
                      placeholder="Paste any claim or news statement to verify against live sources..."
                      aria-label="Claim to fact check"
                      className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-[#0d1424] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={state.isLoading}
                      className="min-h-[44px] cursor-pointer rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-5 text-sm font-medium text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
                    >
                      Verify Claim
                    </button>
                  </form>

                  {state.factCheck && (
                    <div className="space-y-4">
                      <div className="rounded-2xl border border-white/15 bg-[#0b1222] p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <VerdictBadge verdict={state.factCheck.verdict} />
                          <span className="font-mono-tabular text-xs text-slate-400">
                            Checked{' '}
                            {new Date(
                              state.factCheck.checkedAt,
                            ).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-white">
                          “{state.factCheck.claim}”
                        </p>
                        {state.factCheck.outdatedWarning && (
                          <div className="rounded-xl border border-amber-400/30 bg-amber-950/40 p-3 text-xs text-amber-100">
                            {state.factCheck.outdatedWarning}
                          </div>
                        )}
                        <p className="text-sm leading-relaxed text-slate-200">
                          {state.factCheck.explanation}
                        </p>
                      </div>

                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="rounded-xl border border-white/10 bg-[#0b1120] p-3.5 space-y-1.5">
                          <p className="text-xs font-semibold text-emerald-300 uppercase">
                            Supporting Evidence
                          </p>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                            {state.factCheck.supportingPoints.length > 0 ? (
                              state.factCheck.supportingPoints.map((p, i) => (
                                <li key={i}>{p}</li>
                              ))
                            ) : (
                              <li className="list-none text-slate-500">
                                None verified from retrieved sources.
                              </li>
                            )}
                          </ul>
                        </div>
                        <div className="rounded-xl border border-white/10 bg-[#0b1120] p-3.5 space-y-1.5">
                          <p className="text-xs font-semibold text-rose-300 uppercase">
                            Contradicting / Caveats
                          </p>
                          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-300">
                            {state.factCheck.contradictingPoints.map((p, i) => (
                              <li key={i}>{p}</li>
                            ))}
                            {state.factCheck.missingContext.map((m, i) => (
                              <li key={`ctx-${i}`} className="text-amber-200/90">
                                Context: {m}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold text-slate-400 uppercase">
                          Verified Sources ({state.factCheck.citations.length})
                        </h4>
                        <div className="grid gap-2.5 md:grid-cols-2">
                          {state.factCheck.citations.map((c) => (
                            <CitationRow key={c.url} citation={c} />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 7: PERSISTENT RESEARCH HISTORY                             */}
          {/* ============================================================== */}
          {state.activeTab === 'history' && (
            <div className="mx-auto max-w-4xl space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <History className="h-4 w-4 text-cyan-300" />
                  <span>
                    Saved Research History ({state.history.length})
                  </span>
                </div>
                {state.history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void researchEngine.clearAllHistory()}
                    className="cursor-pointer rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-500/20"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {state.history.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-8 text-center text-xs text-slate-400">
                  No saved research queries yet. Searches, weather lookups, Wikipedia articles, website summaries, and fact-checks are saved automatically across restarts.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {state.history.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1120] p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tabular text-[11px] text-slate-400">
                          <span className="font-semibold text-cyan-300 uppercase">
                            {item.kind.replace('_', ' ')}
                          </span>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <span aria-hidden="true">·</span>
                            <Clock className="h-3 w-3" />
                            {new Date(item.createdAt).toLocaleString()}
                          </span>
                          <span className="whitespace-nowrap">
                            <span aria-hidden="true">· </span>
                            {item.citationsCount} sources
                          </span>
                        </div>
                        <p className="truncate text-sm font-semibold text-slate-100">
                          {item.title}
                        </p>
                        <p className="line-clamp-1 text-xs text-slate-400">
                          {item.summary}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            researchEngine.restoreHistoryEntry(item)
                          }
                          className="min-h-[36px] cursor-pointer rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void researchEngine.deleteHistoryItem(item.id)
                          }
                          aria-label={`Delete ${item.title}`}
                          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:border-rose-400/35 hover:text-rose-200"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
