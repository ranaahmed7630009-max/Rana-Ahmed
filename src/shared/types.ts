export type AssistantState =
  | 'disconnected'
  | 'connecting'
  | 'listening'
  | 'speaking';

export type TaskIntent =
  | 'voice_chat'
  | 'writing'
  | 'image_studio'
  | 'pc_control'
  | 'internet_research'
  | 'memory_recall'
  | 'memory_manage'
  | 'coding_build'
  | 'coding_debug'
  | 'coding_explain'
  | 'vision_inspect'
  | 'browser_action'
  | 'personal_assistant';

export type ImageStylePreset =
  | 'natural'
  | 'realistic'
  | 'cinematic'
  | 'anime'
  | '3d'
  | 'fantasy'
  | 'artistic'
  | 'cartoon';

export type ImageAspectRatio = '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
export type ImageQualityTier = 'standard' | '2k' | '4k';
export type ImageStudioMode = 'generate' | 'edit' | 'variation' | 'enhance';
export type ImageProviderId =
  | 'auto'
  | 'gemini'
  | 'openai'
  | 'stability'
  | 'huggingface';

export interface ImageProviderStatus {
  id: Exclude<ImageProviderId, 'auto'>;
  label: string;
  configured: boolean;
  supportsEdit: boolean;
  supports4k: boolean;
  cooldownRemainingSec: number;
  quotaNote: string;
}

export interface ImageGenerationRequest {
  mode: ImageStudioMode;
  prompt: string;
  style: ImageStylePreset;
  aspectRatio: ImageAspectRatio;
  quality?: ImageQualityTier | 'high';
  provider?: ImageProviderId;
  preserveIdentity?: boolean;
  referenceImageBase64?: string;
  referenceMimeType?: string;
}

export interface GeneratedImageResult {
  id: string;
  mode: ImageStudioMode;
  prompt: string;
  optimizedPrompt?: string;
  savedPromptTokens?: number;
  style: ImageStylePreset;
  aspectRatio: ImageAspectRatio;
  quality: ImageQualityTier;
  resolutionLabel: string;
  providerUsed: Exclude<ImageProviderId, 'auto'>;
  imageDataUrl: string;
  mimeType: string;
  caption?: string;
  createdAt: number;
}

// ============================================================================
// ULTRON Advanced Personal Assistant Mode
// ============================================================================

export type AssistantTab =
  | 'overview'
  | 'calendar'
  | 'reminders'
  | 'tasks'
  | 'alarms'
  | 'notes'
  | 'history';

export type RecurrenceRule = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
export type ReminderStatus = 'pending' | 'notified' | 'completed' | 'dismissed';

export interface AssistantReminder {
  id: string;
  title: string;
  notes: string;
  remindAt: number;
  recurrence: RecurrenceRule;
  timezone: string;
  status: ReminderStatus;
  snoozedUntil: number | null;
  notifiedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export type CalendarViewMode = 'day' | 'week' | 'month';
export type CalendarEventSource = 'local' | 'google';

export interface AssistantCalendarEvent {
  id: string;
  title: string;
  description: string;
  startAt: number;
  endAt: number;
  allDay: boolean;
  location: string;
  reminderMinutes: number;
  recurrence: RecurrenceRule;
  source: CalendarEventSource;
  externalId: string | null;
  attendees: string[];
  createdAt: number;
  updatedAt: number;
}

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed';

export interface AssistantTask {
  id: string;
  projectId: string | null;
  title: string;
  description: string;
  priority: TaskPriority;
  category: string;
  status: TaskStatus;
  deadlineAt: number | null;
  completedAt: number | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface AssistantProject {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'completed' | 'archived';
  deadlineAt: number | null;
  createdAt: number;
  updatedAt: number;
  totalTasks?: number;
  completedTasks?: number;
  pendingTasks?: number;
  overdueTasks?: number;
  progressPercent?: number;
}

export type AlarmSoundId = 'pulse' | 'chime' | 'amber' | 'zen';

export interface AssistantAlarm {
  id: string;
  label: string;
  timeHhmm: string;
  repeatDays: string[];
  enabled: boolean;
  soundId: AlarmSoundId;
  snoozeMinutes: number;
  snoozedUntil: number | null;
  lastTriggeredDate: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface AssistantNote {
  id: string;
  folder: string;
  title: string;
  content: string;
  pinned: boolean;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ConversationSummaryItem {
  id: string;
  title: string;
  startedAt: number;
  endedAt: number | null;
  languagePreference: string;
  summary: string;
  turnCount: number;
  lastMessageAt: number;
  previewText: string;
}

export interface ConversationTurnItem {
  id: string;
  conversationId: string;
  role: 'user' | 'ultron';
  content: string;
  createdAt: number;
}

export interface ConversationDetail {
  conversation: ConversationSummaryItem;
  turns: ConversationTurnItem[];
}

export interface DailyBriefingPlan {
  generatedAt: number;
  timezone: string;
  periodLabel: 'Morning Briefing' | 'Afternoon Check-in' | 'Evening Review';
  headline: string;
  morningBriefing: string;
  todayScheduleSummary: string[];
  prioritySuggestions: Array<{
    taskId?: string;
    title: string;
    reason: string;
    priority: TaskPriority;
  }>;
  freeTimeWindows: string[];
  deadlineAlerts: string[];
  dailyProgressSummary: string;
  eveningReview: string;
  usedAi: boolean;
}

export interface AssistantConfirmationChallenge {
  requiresConfirmation: true;
  confirmToken: string;
  entityType:
    | 'reminder'
    | 'event'
    | 'task'
    | 'project'
    | 'alarm'
    | 'note'
    | 'conversation'
    | 'google_event';
  action: 'delete' | 'google_create' | 'google_update' | 'google_delete';
  targetId: string;
  question: string;
  expiresAt: number;
}

export interface AssistantBackupInfo {
  filename: string;
  sizeBytes: number;
  createdAt: number;
}

export interface AssistantOverviewSnapshot {
  timezone: string;
  reminders: AssistantReminder[];
  events: AssistantCalendarEvent[];
  tasks: AssistantTask[];
  projects: AssistantProject[];
  alarms: AssistantAlarm[];
  notes: AssistantNote[];
  backups: AssistantBackupInfo[];
}


export type SupportedLanguagePreference = 'english' | 'bengali' | 'mixed';

export type CodingMode = 'generate' | 'debug' | 'refactor' | 'explain' | 'review';

export type WritingCategory =
  | 'auto'
  | 'code'
  | 'email'
  | 'story'
  | 'script'
  | 'application'
  | 'prompt'
  | 'document'
  | 'message';

export interface WritingStreamRequest {
  prompt: string;
  category?: WritingCategory;
  responseLanguage?: SupportedLanguagePreference;
  currentContent?: string;
  currentTitle?: string;
  conversationSummary?: string;
  isFollowUp?: boolean;
}

export interface ProjectFile {
  path: string;
  language: string;
  content: string;
}

export interface CodeDiagnostic {
  id: string;
  severity: 'error' | 'warning' | 'info';
  filePath: string;
  line?: number;
  message: string;
  suggestion?: string;
}

export interface PendingCodeProposal {
  id: string;
  summary: string;
  explanation: string;
  files: ProjectFile[];
  diagnostics: CodeDiagnostic[];
  setupInstructions: string[];
}

export type DevStackTemplateId =
  | 'html_web'
  | 'react_ts'
  | 'python_app'
  | 'node_api'
  | 'electron_win';

export type DevWorkbenchTab = 'chat' | 'errors' | 'terminal' | 'preview';

export type DevWorkflowStepStatus = 'pending' | 'active' | 'done' | 'failed';

export interface DevWorkflowStep {
  step: number;
  title: string;
  detail: string;
  status: DevWorkflowStepStatus;
}

export interface DevChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  workflowSteps?: DevWorkflowStep[];
  timestamp: number;
}

export interface DevTerminalCommandValidation {
  allowed: boolean;
  requiresConfirmation: boolean;
  category:
    | 'validation'
    | 'test'
    | 'build'
    | 'install'
    | 'python_check'
    | 'git_readonly'
    | 'blocked';
  reason?: string;
  normalizedCommand: string;
  executable: string;
  args: string[];
  explanation: string;
}

export interface DevTerminalRunResult {
  command: string;
  executed: boolean;
  requiresConfirmation?: boolean;
  confirmToken?: string;
  question?: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  testedNotice: string;
  explanation?: string;
}

export interface DevErrorAnalysisResult {
  errorType: string;
  rootCause: string;
  missingDependencies: string[];
  affectedFiles: Array<{ path: string; line?: number; reason: string }>;
  stepByStepFixes: string[];
  suggestedCommand?: string;
  fixedFiles?: ProjectFile[];
  usedAi: boolean;
}

export interface DevWorkspaceBackup {
  id: string;
  targetPath: string;
  reason: string;
  createdAt: number;
  sizeBytes: number;
}

export interface DevTreeEntry {
  path: string;
  name: string;
  kind: 'file' | 'folder';
  language?: string;
}

export interface CodingAssistRequest {
  prompt: string;
  mode: CodingMode;
  languageHint?: string;
  responseLanguage?: SupportedLanguagePreference;
  files: ProjectFile[];
  activeFilePath?: string;
  imageBase64?: string;
  conversationSummary?: string;
  terminalOutput?: string;
  explainLineByLine?: boolean;
}

export interface CodingAssistResponse {
  summary: string;
  explanation: string;
  files: ProjectFile[];
  diagnostics: CodeDiagnostic[];
  setupInstructions: string[];
  hasProjectChanges: boolean;
  workflowSteps?: DevWorkflowStep[];
  recommendedCommands?: string[];
}

export interface ToolCallItem {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResponseItem {
  id: string;
  name: string;
  response: Record<string, unknown>;
}

export interface ActionPortalItem {
  id: string;
  toolName: string;
  title: string;
  subtitle: string;
  url?: string;
  copiedText?: string;
  timestamp: number;
}

export interface ActiveTimerState {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  isCompleted: boolean;
}

export interface VisionAttachment {
  id: string;
  dataUrl: string;
  base64Jpeg: string;
  label: string;
  source: 'upload' | 'camera';
  timestamp: number;
}

export type MemoryCategory =
  | 'personal_info'
  | 'preferences'
  | 'important_conversations'
  | 'projects_tasks'
  | 'previous_instructions'
  | 'goals_plans'
  | 'important_dates'
  | 'past_decisions'
  | 'frequent_topics';

export type MemoryStatus = 'active' | 'historical' | 'unfinished';
export type MemorySourceType = 'exact_turn' | 'synthesized_memory' | 'manual_note';

export interface MemoryEntry {
  id: string;
  conversationId: string;
  userMessage: string;
  ultronResponse: string;
  summary: string;
  category: MemoryCategory;
  keywords: string[];
  relatedProject: string | null;
  importance: number;
  status: MemoryStatus;
  supersededById: string | null;
  relatedMemoryIds: string[];
  sourceType: MemorySourceType;
  mentionCount: number;
  hasEmbedding: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface MemorySearchResult extends MemoryEntry {
  score: number;
  matchReason: string;
}

export interface MemoryRecallPacket {
  query: string;
  timeRangeLabel: string | null;
  exactMatches: MemorySearchResult[];
  summarizedMemories: MemorySearchResult[];
  found: boolean;
}

export interface MemoryStats {
  totalMemories: number;
  totalTurns: number;
  unfinishedCount: number;
  historicalCount: number;
  categoryCounts: Record<MemoryCategory, number>;
  backupCount: number;
}

export interface MemoryBackupInfo {
  filename: string;
  sizeBytes: number;
  createdAt: number;
}

export type ClientToServerMessage =
  | { type: 'audio'; data: string }
  | { type: 'video'; data: string; mimeType: 'image/jpeg' }
  | { type: 'contextNote'; text: string }
  | { type: 'toolResponse'; functionResponses: ToolResponseItem[] };

export type ServerToClientMessage =
  | { type: 'ready' }
  | { type: 'audio'; data: string }
  | { type: 'inputTranscript'; text: string }
  | { type: 'outputTranscript'; text: string }
  | { type: 'memorySynced'; memoryId: string; summary: string; category: MemoryCategory }
  | { type: 'interrupted' }
  | { type: 'turnComplete' }
  | { type: 'toolCall'; functionCalls: ToolCallItem[] }
  | { type: 'error'; message: string };

export type PcRuntimeEnvironment = 'electron-windows' | 'electron-other' | 'node-windows' | 'node-linux';

export interface PcPermissionsConfig {
  allowAppLaunch: boolean;
  allowAppClose: boolean;
  allowFileRead: boolean;
  allowFileWrite: boolean;
  allowFileDelete: boolean;
  allowCommandExecution: boolean;
  allowVolumeAndMedia: boolean;
  allowScreenshotCapture: boolean;
  allowPowerActions: boolean;
  requireConfirmForCloseApp: boolean;
  requireConfirmForDeleteOrOverwrite: boolean;
  requireConfirmForShareScreenshot: boolean;
  requireConfirmForPowerActions: boolean;
}

export interface PcActionLogEntry {
  id: string;
  category: 'app' | 'file' | 'web' | 'volume' | 'media' | 'screenshot' | 'command' | 'power' | 'permission';
  action: string;
  target: string;
  status: 'success' | 'blocked' | 'error' | 'pending_confirm';
  detail: string;
  createdAt: number;
}

export interface PcConfirmationChallenge {
  requiresConfirmation: true;
  confirmToken: string;
  actionType: 'close_app' | 'delete_file' | 'overwrite_file' | 'share_screenshot' | 'shutdown' | 'restart';
  question: string;
  target: string;
  expiresAt: number;
}

export interface PcAppInfo {
  id: string;
  name: string;
  category: 'browser' | 'dev' | 'productivity' | 'system' | 'media';
  running: boolean;
  pids: number[];
  installedOrAvailable: boolean;
}

export interface PcRunningProcess {
  pid: number;
  name: string;
}

export type PcRootKey = 'workspace' | 'downloads' | 'documents' | 'desktop' | 'pictures' | 'screenshots';

export interface PcFileEntry {
  name: string;
  relativePath: string;
  rootKey: PcRootKey;
  kind: 'file' | 'folder';
  sizeBytes: number;
  modifiedAt: number;
  extension: string;
}

export interface PcDirectoryListing {
  rootKey: PcRootKey;
  rootLabel: string;
  currentPath: string;
  entries: PcFileEntry[];
  availableRoots: Array<{ key: PcRootKey; label: string; exists: boolean }>;
}

export interface PcFileReadResult {
  name: string;
  relativePath: string;
  rootKey: PcRootKey;
  kind: 'text' | 'pdf';
  sizeBytes: number;
  modifiedAt: number;
  content: string;
  truncated: boolean;
}

export interface PcVolumeState {
  supported: boolean;
  level: number | null;
  muted: boolean | null;
  platformNote: string;
}

export type PcMediaAction = 'play_pause' | 'next' | 'previous' | 'stop';

export type PcScreenshotMode = 'desktop' | 'active_window';

export interface PcScreenshotResult {
  id: string;
  filename: string;
  rootKey: PcRootKey;
  relativePath: string;
  mode: PcScreenshotMode;
  dataUrl: string;
  mimeType: 'image/png';
  createdAt: number;
  sharedWithVision: boolean;
}

export type PcCommandShell = 'powershell' | 'cmd';

export interface PcCommandValidationResult {
  allowed: boolean;
  shell: PcCommandShell;
  normalizedCommand: string;
  args: string[];
  riskLevel: 'read_only' | 'network_probe' | 'blocked';
  reason?: string;
}

export interface PcCommandExecutionResult {
  allowed: boolean;
  shell: PcCommandShell;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  platformNote?: string;
  blockedReason?: string;
}

export type PcPowerAction = 'shutdown' | 'restart' | 'cancel';

export interface PcSystemStatus {
  platform: string;
  arch: string;
  hostname: string;
  username: string;
  uptimeSeconds: number;
  totalMemoryMb: number;
  freeMemoryMb: number;
  cpuCount: number;
  isWindows: boolean;
  isElectron: boolean;
  runtimeLabel: string;
  pendingPowerTimer: { action: 'shutdown' | 'restart'; scheduledAt: number } | null;
  screenshotFolderRoot: PcRootKey;
}

export type ResearchModeTab =
  | 'search'
  | 'news'
  | 'weather'
  | 'knowledge'
  | 'summarize'
  | 'research'
  | 'history';

export interface ResearchCitation {
  title: string;
  url: string;
  domain: string;
  faviconUrl: string | null;
  publishedAt?: string | null;
  snippet?: string;
  freshnessLabel?: 'current' | 'dated' | 'historical' | 'unknown';
  sourceType?: 'web' | 'news' | 'wikipedia' | 'youtube' | 'weather';
}

export interface LiveWebSearchResult {
  query: string;
  answer: string;
  freshnessSummary: string;
  citations: ResearchCitation[];
  cached: boolean;
  searchedAt: number;
  providerNote: string;
}

export type NewsCategory = 'breaking' | 'technology' | 'world' | 'science' | 'business';

export interface NewsArticleItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  sourceName: string;
  domain: string;
  faviconUrl: string | null;
  publishedAt: string | null;
  ageLabel: string;
  isBreakingFresh: boolean;
  category: NewsCategory;
}

export interface NewsFeedResponse {
  category: NewsCategory;
  query: string;
  briefing: string | null;
  articles: NewsArticleItem[];
  cached: boolean;
  fetchedAt: number;
}

export interface WeatherHourlyPoint {
  time: string;
  temperatureC: number;
  precipitationProbability: number;
  condition: string;
}

export interface WeatherDailyPoint {
  date: string;
  weekday: string;
  tempMaxC: number;
  tempMinC: number;
  precipitationProbabilityMax: number;
  precipitationSumMm: number;
  condition: string;
}

export interface WeatherResponse {
  locationLabel: string;
  latitude: number;
  longitude: number;
  timezone: string;
  observedAt: string;
  temperatureC: number;
  apparentTemperatureC: number;
  humidityPercent: number;
  windSpeedKmh: number;
  precipitationMm: number;
  condition: string;
  hourly: WeatherHourlyPoint[];
  daily: WeatherDailyPoint[];
  cached: boolean;
}

export interface WikipediaArticleResult {
  query: string;
  language: 'en' | 'bn';
  title: string;
  summary: string;
  simpleExplanation: string | null;
  url: string;
  thumbnailUrl: string | null;
  lastModified: string | null;
  relatedMatches: Array<{ title: string; snippet: string; url: string }>;
  sourceAttribution: string;
  cached: boolean;
}

export interface YouTubeVideoItem {
  id: string;
  title: string;
  channelTitle: string;
  url: string;
  thumbnailUrl: string;
  publishedLabel: string | null;
  durationLabel: string | null;
  description: string | null;
}

export interface YouTubeSearchResponse {
  query: string;
  providerUsed: 'youtube_data_api' | 'youtube_web_search' | 'google_search';
  videos: YouTubeVideoItem[];
  cached: boolean;
  fetchedAt: number;
}

export type SummaryLength = 'short' | 'medium' | 'detailed';

export interface WebpageLinkItem {
  text: string;
  url: string;
}

export interface WebpageFormSummary {
  action: string;
  method: string;
  fieldNames: string[];
}

export interface WebsiteSummaryResponse {
  url: string;
  finalUrl: string;
  domain: string;
  faviconUrl: string | null;
  title: string;
  publishedAt: string | null;
  accessRestricted: boolean;
  restrictionReason: string | null;
  length: SummaryLength;
  overview: string;
  keyPoints: string[];
  difficultConceptsExplained: string[];
  factsAndDates: string[];
  opinionsNoted: string[];
  internalLinks: WebpageLinkItem[];
  formsDetected: WebpageFormSummary[];
  requiresPermissionForForms: boolean;
  cached: boolean;
  summarizedAt: number;
}

export interface DeepResearchSection {
  heading: string;
  summary: string;
  keyFacts: string[];
  citationUrls: string[];
}

export interface DeepResearchReport {
  topic: string;
  executiveSummary: string;
  sections: DeepResearchSection[];
  agreements: string[];
  disagreements: string[];
  missingOrUncertain: string[];
  factsVsOpinions: {
    verifiedFacts: string[];
    opinionsAndInterpretations: string[];
    assumptionsOrGaps: string[];
  };
  citations: ResearchCitation[];
  cached: boolean;
  generatedAt: number;
}

export type FactCheckVerdict = 'Supported' | 'Contradicted' | 'Unverified';

export interface FactCheckResponse {
  claim: string;
  verdict: FactCheckVerdict;
  explanation: string;
  outdatedWarning: string | null;
  supportingPoints: string[];
  contradictingPoints: string[];
  missingContext: string[];
  citations: ResearchCitation[];
  cached: boolean;
  checkedAt: number;
}

export interface ResearchHistoryEntry {
  id: string;
  kind: 'search' | 'news' | 'weather' | 'wikipedia' | 'youtube' | 'summarize' | 'research' | 'fact_check' | 'navigate';
  query: string;
  title: string;
  summary: string;
  citationsCount: number;
  payloadJson: string;
  createdAt: number;
}

export type VisionTab =
  | 'overview'
  | 'objects'
  | 'ocr'
  | 'screen'
  | 'document'
  | 'history';

export type VisionAnalysisMode =
  | 'general'
  | 'screenshot'
  | 'objects'
  | 'ocr'
  | 'vqa';

export type VisionSourceKind =
  | 'upload'
  | 'camera'
  | 'screen'
  | 'pc_screenshot';

export type CameraPermissionState =
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'unsupported'
  | 'unknown';

export type VisionConfidenceLevel = 'high' | 'medium' | 'low';

export interface DetectedObjectBox {
  id: string;
  label: string;
  confidence: number;
  confidenceLevel: VisionConfidenceLevel;
  box2d: [number, number, number, number];
  uncertain: boolean;
  note?: string;
}

export interface VisionUiElement {
  elementType: string;
  label: string;
  purpose: string;
  locationHint?: string;
}

export interface VisionAnalysisResponse {
  id: string;
  mode: VisionAnalysisMode;
  source: VisionSourceKind;
  label: string;
  question: string | null;
  summary: string;
  answer: string;
  sceneDescription: string;
  colorsAndShapes: string[];
  visualDetails: string[];
  appContext: string | null;
  uiElements: VisionUiElement[];
  errorsDetected: string[];
  troubleshootingSteps: string[];
  objects: DetectedObjectBox[];
  objectCounts: Array<{ label: string; count: number }>;
  uncertaintyNotes: string[];
  analyzedAt: number;
}

export type OcrEngineChoice = 'auto' | 'gemini' | 'tesseract';

export interface OcrExtractionResult {
  id: string;
  label: string;
  engineUsed: 'gemini' | 'tesseract';
  languageDetected: string;
  fullText: string;
  blocks: Array<{ heading?: string; text: string }>;
  uncertainSegments: string[];
  extractedAt: number;
}

export type VisionDocumentKind =
  | 'pdf'
  | 'docx'
  | 'txt'
  | 'csv'
  | 'xlsx'
  | 'markdown';

export interface VisionDocumentTable {
  title: string;
  headers: string[];
  rows: string[][];
}

export interface VisionDocumentSection {
  index: number;
  heading: string;
  contentPreview: string;
  lineStart: number;
}

export interface VisionDocumentAnalysisResponse {
  id: string;
  filename: string;
  documentKind: VisionDocumentKind;
  sizeBytes: number;
  question: string | null;
  summary: string;
  answer: string | null;
  keyInformation: string[];
  complexExplanations: string[];
  sections: VisionDocumentSection[];
  matchingSections: Array<{ heading: string; excerpt: string }>;
  tables: VisionDocumentTable[];
  extractedTextPreview: string;
  totalCharacters: number;
  usedVisualPdfScan: boolean;
  missingInfoNotice: string | null;
  analyzedAt: number;
}

export interface VisionHistoryEntry {
  id: string;
  kind: 'image' | 'screenshot' | 'objects' | 'ocr' | 'document' | 'camera';
  label: string;
  question: string | null;
  summary: string;
  textPreview: string | null;
  objectCount: number;
  createdAt: number;
}



