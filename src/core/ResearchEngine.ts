import type {
  DeepResearchReport,
  FactCheckResponse,
  LiveWebSearchResult,
  NewsCategory,
  NewsFeedResponse,
  ResearchHistoryEntry,
  ResearchModeTab,
  SummaryLength,
  WeatherResponse,
  WebsiteSummaryResponse,
  WikipediaArticleResult,
  YouTubeSearchResponse,
} from '../shared/types';
import { validatePublicHttpUrl } from './ResearchLogic';

export interface ResearchEngineState {
  activeTab: ResearchModeTab;
  searchResult: LiveWebSearchResult | null;
  newsFeed: NewsFeedResponse | null;
  weather: WeatherResponse | null;
  requiresLocationPrompt: boolean;
  wikipedia: WikipediaArticleResult | null;
  youtube: YouTubeSearchResponse | null;
  websiteSummary: WebsiteSummaryResponse | null;
  deepResearch: DeepResearchReport | null;
  factCheck: FactCheckResponse | null;
  researchModeSubTab: 'research' | 'fact_check';
  history: ResearchHistoryEntry[];
  isLoading: boolean;
  loadingLabel: string | null;
  error: string | null;
}

export type ResearchEngineListener = (state: ResearchEngineState) => void;

export class ResearchEngine {
  private state: ResearchEngineState = {
    activeTab: 'search',
    searchResult: null,
    newsFeed: null,
    weather: null,
    requiresLocationPrompt: false,
    wikipedia: null,
    youtube: null,
    websiteSummary: null,
    deepResearch: null,
    factCheck: null,
    researchModeSubTab: 'research',
    history: [],
    isLoading: false,
    loadingLabel: null,
    error: null,
  };

  private listeners = new Set<ResearchEngineListener>();

  public getState(): ResearchEngineState {
    return {
      ...this.state,
      history: [...this.state.history],
    };
  }

  public subscribe(listener: ResearchEngineListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setTab(tab: ResearchModeTab): void {
    this.state = { ...this.state, activeTab: tab, error: null };
    this.emit();
  }

  public setResearchSubTab(sub: 'research' | 'fact_check'): void {
    this.state = { ...this.state, researchModeSubTab: sub, error: null };
    this.emit();
  }

  public clearError(): void {
    this.state = { ...this.state, error: null };
    this.emit();
  }

  private async requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const data = (await res.json()) as T & { error?: string };
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  public async refreshHistory(limit = 40): Promise<ResearchHistoryEntry[]> {
    try {
      const data = await this.requestJson<{ history: ResearchHistoryEntry[] }>(
        `/api/research/history?limit=${limit}`,
      );
      this.state = { ...this.state, history: data.history };
      this.emit();
      return data.history;
    } catch {
      return this.state.history;
    }
  }

  public async deleteHistoryItem(id: string): Promise<void> {
    const data = await this.requestJson<{ history: ResearchHistoryEntry[] }>(
      `/api/research/history/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    );
    this.state = { ...this.state, history: data.history };
    this.emit();
  }

  public async clearAllHistory(): Promise<void> {
    await this.requestJson<{ history: ResearchHistoryEntry[] }>(
      '/api/research/history',
      { method: 'DELETE' },
    );
    this.state = { ...this.state, history: [] };
    this.emit();
  }

  public async searchWeb(query: string): Promise<LiveWebSearchResult> {
    this.state = {
      ...this.state,
      activeTab: 'search',
      isLoading: true,
      loadingLabel: `Searching live web for "${query}"...`,
      error: null,
    };
    this.emit();
    try {
      const result = await this.requestJson<LiveWebSearchResult>(
        '/api/research/search',
        {
          method: 'POST',
          body: JSON.stringify({ query }),
        },
      );
      this.state = {
        ...this.state,
        searchResult: result,
        isLoading: false,
        loadingLabel: null,
      };
      this.emit();
      void this.refreshHistory();
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Live web search failed.';
      this.state = {
        ...this.state,
        isLoading: false,
        loadingLabel: null,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public async fetchNews(
    category: NewsCategory = 'breaking',
    query = '',
  ): Promise<NewsFeedResponse> {
    this.state = {
      ...this.state,
      activeTab: 'news',
      isLoading: true,
      loadingLabel: query
        ? `Fetching ${category} news for "${query}"...`
        : `Loading latest ${category} headlines...`,
      error: null,
    };
    this.emit();
    try {
      const feed = await this.requestJson<NewsFeedResponse>(
        `/api/research/news?category=${encodeURIComponent(category)}&query=${encodeURIComponent(query)}`,
      );
      this.state = {
        ...this.state,
        newsFeed: feed,
        isLoading: false,
        loadingLabel: null,
      };
      this.emit();
      if (query.trim()) void this.refreshHistory();
      return feed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load news.';
      this.state = {
        ...this.state,
        isLoading: false,
        loadingLabel: null,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public async getWeather(params: {
    location?: string;
    lat?: number;
    lon?: number;
  }): Promise<WeatherResponse> {
    const loc = params.location?.trim() ?? '';
    const hasCoords =
      typeof params.lat === 'number' && typeof params.lon === 'number';

    if (!loc && !hasCoords) {
      this.state = {
        ...this.state,
        activeTab: 'weather',
        requiresLocationPrompt: true,
        error: null,
      };
      this.emit();
      throw new Error(
        'Location permission or a city name is needed to check local weather.',
      );
    }

    this.state = {
      ...this.state,
      activeTab: 'weather',
      requiresLocationPrompt: false,
      isLoading: true,
      loadingLabel: loc
        ? `Fetching live weather for ${loc}...`
        : 'Fetching weather for your coordinates...',
      error: null,
    };
    this.emit();

    try {
      const qs = hasCoords
        ? `lat=${encodeURIComponent(String(params.lat))}&lon=${encodeURIComponent(String(params.lon))}${loc ? `&location=${encodeURIComponent(loc)}` : ''}`
        : `location=${encodeURIComponent(loc)}`;
      const weather = await this.requestJson<WeatherResponse>(
        `/api/research/weather?${qs}`,
      );
      this.state = {
        ...this.state,
        weather,
        requiresLocationPrompt: false,
        isLoading: false,
        loadingLabel: null,
      };
      this.emit();
      void this.refreshHistory();
      return weather;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load weather.';
      this.state = {
        ...this.state,
        isLoading: false,
        loadingLabel: null,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public async requestBrowserGeolocationWeather(): Promise<WeatherResponse> {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      throw new Error(
        'Browser geolocation is unavailable. Please enter a city name instead.',
      );
    }

    const coords = await new Promise<{ lat: number; lon: number }>(
      (resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              lat: pos.coords.latitude,
              lon: pos.coords.longitude,
            }),
          (err) =>
            reject(
              new Error(
                err.code === 1
                  ? 'Location permission was declined. Enter any city name manually.'
                  : 'Unable to determine your location right now.',
              ),
            ),
          { timeout: 10000, maximumAge: 300000 },
        );
      },
    );

    return this.getWeather({ lat: coords.lat, lon: coords.lon });
  }

  public async searchWikipedia(
    query: string,
    simple = true,
  ): Promise<WikipediaArticleResult> {
    this.state = {
      ...this.state,
      activeTab: 'knowledge',
      isLoading: true,
      loadingLabel: `Searching Wikipedia for "${query}"...`,
      error: null,
    };
    this.emit();
    try {
      const article = await this.requestJson<WikipediaArticleResult>(
        `/api/research/wikipedia?query=${encodeURIComponent(query)}&simple=${simple ? 'true' : 'false'}`,
      );
      this.state = {
        ...this.state,
        wikipedia: article,
        isLoading: false,
        loadingLabel: null,
      };
      this.emit();
      void this.refreshHistory();
      return article;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Wikipedia search failed.';
      this.state = {
        ...this.state,
        isLoading: false,
        loadingLabel: null,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public async searchYouTube(query: string): Promise<YouTubeSearchResponse> {
    this.state = {
      ...this.state,
      activeTab: 'knowledge',
      isLoading: true,
      loadingLabel: `Searching YouTube for "${query}"...`,
      error: null,
    };
    this.emit();
    try {
      const yt = await this.requestJson<YouTubeSearchResponse>(
        `/api/research/youtube?query=${encodeURIComponent(query)}`,
      );
      this.state = {
        ...this.state,
        youtube: yt,
        isLoading: false,
        loadingLabel: null,
      };
      this.emit();
      void this.refreshHistory();
      return yt;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'YouTube search failed.';
      this.state = {
        ...this.state,
        isLoading: false,
        loadingLabel: null,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public async summarizeWebsite(params: {
    url: string;
    length?: SummaryLength;
    focusQuery?: string;
  }): Promise<WebsiteSummaryResponse> {
    const validated = validatePublicHttpUrl(params.url);
    if (!validated.ok) {
      this.state = {
        ...this.state,
        activeTab: 'summarize',
        error: validated.reason,
      };
      this.emit();
      throw new Error(validated.reason);
    }

    this.state = {
      ...this.state,
      activeTab: 'summarize',
      isLoading: true,
      loadingLabel: `Reading and summarizing ${validated.domain}...`,
      error: null,
    };
    this.emit();
    try {
      const summary = await this.requestJson<WebsiteSummaryResponse>(
        '/api/research/summarize',
        {
          method: 'POST',
          body: JSON.stringify({
            url: validated.url,
            length: params.length ?? 'medium',
            focusQuery: params.focusQuery ?? '',
          }),
        },
      );
      this.state = {
        ...this.state,
        websiteSummary: summary,
        isLoading: false,
        loadingLabel: null,
      };
      this.emit();
      void this.refreshHistory();
      return summary;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Website summarization failed.';
      this.state = {
        ...this.state,
        isLoading: false,
        loadingLabel: null,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public async runDeepResearch(topic: string): Promise<DeepResearchReport> {
    this.state = {
      ...this.state,
      activeTab: 'research',
      researchModeSubTab: 'research',
      isLoading: true,
      loadingLabel: `Cross-checking sources and researching "${topic}"...`,
      error: null,
    };
    this.emit();
    try {
      const report = await this.requestJson<DeepResearchReport>(
        '/api/research/deep',
        {
          method: 'POST',
          body: JSON.stringify({ topic }),
        },
      );
      this.state = {
        ...this.state,
        deepResearch: report,
        isLoading: false,
        loadingLabel: null,
      };
      this.emit();
      void this.refreshHistory();
      return report;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Deep research synthesis failed.';
      this.state = {
        ...this.state,
        isLoading: false,
        loadingLabel: null,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public async factCheckClaim(claim: string): Promise<FactCheckResponse> {
    this.state = {
      ...this.state,
      activeTab: 'research',
      researchModeSubTab: 'fact_check',
      isLoading: true,
      loadingLabel: 'Verifying claim across multiple reliable sources...',
      error: null,
    };
    this.emit();
    try {
      const result = await this.requestJson<FactCheckResponse>(
        '/api/research/fact-check',
        {
          method: 'POST',
          body: JSON.stringify({ claim }),
        },
      );
      this.state = {
        ...this.state,
        factCheck: result,
        isLoading: false,
        loadingLabel: null,
      };
      this.emit();
      void this.refreshHistory();
      return result;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Fact check verification failed.';
      this.state = {
        ...this.state,
        isLoading: false,
        loadingLabel: null,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public restoreHistoryEntry(entry: ResearchHistoryEntry): void {
    try {
      const parsed = JSON.parse(entry.payloadJson) as unknown;
      switch (entry.kind) {
        case 'search':
          this.state = {
            ...this.state,
            activeTab: 'search',
            searchResult: parsed as LiveWebSearchResult,
            error: null,
          };
          break;
        case 'news':
          this.state = {
            ...this.state,
            activeTab: 'news',
            newsFeed: parsed as NewsFeedResponse,
            error: null,
          };
          break;
        case 'weather':
          this.state = {
            ...this.state,
            activeTab: 'weather',
            weather: parsed as WeatherResponse,
            error: null,
          };
          break;
        case 'wikipedia':
          this.state = {
            ...this.state,
            activeTab: 'knowledge',
            wikipedia: parsed as WikipediaArticleResult,
            error: null,
          };
          break;
        case 'youtube':
          this.state = {
            ...this.state,
            activeTab: 'knowledge',
            youtube: parsed as YouTubeSearchResponse,
            error: null,
          };
          break;
        case 'summarize':
          this.state = {
            ...this.state,
            activeTab: 'summarize',
            websiteSummary: parsed as WebsiteSummaryResponse,
            error: null,
          };
          break;
        case 'research':
          this.state = {
            ...this.state,
            activeTab: 'research',
            researchModeSubTab: 'research',
            deepResearch: parsed as DeepResearchReport,
            error: null,
          };
          break;
        case 'fact_check':
          this.state = {
            ...this.state,
            activeTab: 'research',
            researchModeSubTab: 'fact_check',
            factCheck: parsed as FactCheckResponse,
            error: null,
          };
          break;
        default:
          break;
      }
      this.emit();
    } catch {
      this.state = {
        ...this.state,
        error: 'Saved history item could not be parsed.',
      };
      this.emit();
    }
  }

  private emit(): void {
    const snap = this.getState();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
