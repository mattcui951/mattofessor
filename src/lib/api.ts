import { invoke } from '@tauri-apps/api/core';
import type { coachFacts, Provider, Timeline, Turn } from './coach';
import type { GameData } from './gamedata.svelte';
import type { LangId } from './locales';
import type { TftPin } from './tft-pin';
import type { TftBracket, TftHistory, TftIndex, TftSet, TftStats, TftTierData } from './tft';
import type { AugBoard, Board, ChampionPage, Combos } from './types';
import type { AramBracket, AramChampion, AramOverview, AramPicks, Augment, Build, BuildMode, Content, ContentEdit, ContentStatus, FullGame, ImportResult, InGame, ItemOverview, LiveState, MyScore, PlayerScore, Profile, RiftTiers, RiotStatus, Settings, StaticData, Summoner, UpdateState } from './types';

export type Boot = {
  settings: Settings;
  version: string;
  connected: boolean;
  me: Summoner | null;
  language: LangId;
  live: LiveState;
  ingame: InGame | null;
  riotStatus: RiotStatus;
  update: UpdateState;
  updatedFrom: string | null;
};

export const api = {
  bootstrap: () => invoke<Boot>('bootstrap'),
  staticData: (lang: string) => invoke<StaticData>('static_data', { lang }),
  profile: (puuid?: string) => invoke<Profile>('profile', { puuid: puuid ?? null }),
  clearPlayerData: () => invoke<void>('clear_player_data'),
  /** From the local cache only (instant, no client needed); null when never looked up. */
  profileSaved: (puuid: string | null) => invoke<Profile | null>('profile_saved', { puuid }),
  /** Rank and mastery now, games later (`profile`): for a player seen for the first time. */
  profileQuick: (puuid: string) => invoke<Profile>('profile_quick', { puuid }),
  search: (riotId: string) => invoke<string>('search', { riotId }),
  game: (gameId: number) => invoke<FullGame>('game', { gameId }),
  gameTimeline: (gameId: number) => invoke<Timeline>('game_timeline', { gameId }),
  coachProvider: () => invoke<Provider | null>('coach_provider'),
  coachReview: (provider: Provider, lang: LangId, facts: ReturnType<typeof coachFacts>, history: Turn[], question: string) =>
    invoke<Turn['answer']>('coach_review', { provider, lang, facts, history, question }),
  gameScores: (gameId: number) => invoke<PlayerScore[]>('game_scores', { gameId }),
  playerScores: (puuid: string, gameIds: number[]) => invoke<MyScore[]>('player_scores', { puuid, gameIds }),
  build: (championId: number, role: string, mode: BuildMode) => invoke<Build | null>('build', { championId, role, mode }),
  importBuild: (championId: number, role: string, mode: BuildMode, runes: boolean, items: boolean) =>
    invoke<ImportResult>('import_build', { championId, role, mode, runes, items }),
  riftTiers: () => invoke<RiftTiers>('rift_tiers'),
  aramOverview: (bracket: AramBracket) => invoke<AramOverview>('aram_overview', { bracket }),
  aramPicks: (championId: number, bracket: AramBracket) => invoke<AramPicks>('aram_picks', { championId, bracket }),
  aramChampion: (championId: number, bracket: AramBracket) => invoke<AramChampion>('aram_champion', { championId, bracket }),
  augmentNames: (lang: string) => invoke<Record<string, Augment>>('augment_names', { lang }),
  saveSettings: (settings: Settings) => invoke<void>('save_settings', { settings }),
  toggleOverlay: () => invoke<void>('toggle_overlay'),
  hideOverlay: () => invoke<void>('hide_overlay'),
  fitOverlay: (height: number) => invoke<void>('fit_overlay', { height }),
  toggleSpells: () => invoke<void>('toggle_spells'),
  hideSpells: () => invoke<void>('hide_spells'),
  fitSpells: (height: number) => invoke<void>('fit_spells', { height }),
  /** The pinned TFT comp (a snapshot, `tft-pin.ts`) for the player's next games; null unpins. */
  tftPinGet: () => invoke<TftPin | null>('tft_pin_get'),
  tftPinSet: (pin: TftPin | null) => invoke<void>('tft_pin_set', { pin }),
  /** The card of the TFT game that is running, fixed when it started; null outside one. */
  tftCardGet: () => invoke<TftPin | null>('tft_card_get'),
  toggleTftCard: () => invoke<void>('toggle_tft_card'),
  hideTftCard: () => invoke<void>('hide_tft_card'),
  fitTftCard: (height: number) => invoke<void>('fit_tft_card', { height }),
  openProfile: (puuid: string) => invoke<void>('open_profile', { puuid }),
  takeMainRoute: () => invoke<string | null>('take_main_route'),
  logError: (message: string) => invoke<void>('log_error', { message }),
  leagueWindowMode: () => invoke<'fullscreen' | 'windowed' | 'borderless' | 'unknown' | null>('league_window_mode'),
  setBorderless: () => invoke<void>('set_borderless'),
  fullscreenTried: () => invoke<boolean>('fullscreen_tried'),
  dismissFullscreenTried: () => invoke<void>('dismiss_fullscreen_tried'),
  openBuild: (championId: number, mode: BuildMode) => invoke<void>('open_build', { championId, mode }),
  content: () => invoke<Content>('content'),
  contentStatus: () => invoke<ContentStatus>('content_status'),
  gameData: () => invoke<GameData>('game_data'),
  championKeywords: () => invoke<Record<string, string[]>>('champion_keywords'),
  editContent: (edit: ContentEdit) => invoke<Content>('edit_content', { edit }),
  publishContent: () => invoke<void>('publish_content'),
  aramItems: (bracket: AramBracket, patch = '') => invoke<ItemOverview>('aram_items', { bracket, patch }),
  /** Hextech ARAM pages; `patch` "" is the current patch. */
  aramBoard: (patch: string, bracket: AramBracket) => invoke<Board>('aram_board', { patch, bracket }),
  aramAugmentBoard: (patch: string, bracket: AramBracket) => invoke<AugBoard>('aram_augment_board', { patch, bracket }),
  aramCombos: (patch: string, bracket: AramBracket, minGames: number, sort: 'win' | 'delta' | 'games', champions: number[], augments: number[]) =>
    invoke<Combos>('aram_combos', { patch, bracket, minGames, sort, champions, augments }),
  aramChampionPage: (championId: number, patch: string, bracket: AramBracket) => invoke<ChampionPage>('aram_champion_page', { championId, patch, bracket }),
  cardReaderStatus: () => invoke<{ gameLang: LangId | null; missing: boolean; screenBlocked: boolean }>('card_reader_status'),
  /** macOS: ask for screen recording and open its page in System Settings. */
  allowScreenCapture: () => invoke<void>('allow_screen_capture'),
  setRiotKey: (key: string) => invoke<RiotStatus>('set_riot_key', { key }),
  checkUpdate: () => invoke<UpdateState>('check_update'),
  installUpdate: () => invoke<void>('install_update'),
  captureInfo: () => invoke<{ count: number; dir: string }>('capture_info'),
  openCaptures: () => invoke<void>('open_captures'),
  deleteCaptures: () => invoke<void>('delete_captures'),
  /** TFT mode: the published index of patches and brackets, and one bracket's comps (`stale`: a cached copy, no connection). */
  tftIndex: () => invoke<{ index: TftIndex; stale: boolean }>('tft_index'),
  /** Any file the index lists, by its path (statistics, set data, history). */
  tftFile: <T = TftStats | TftSet | TftHistory>(path: string) => invoke<{ data: T; stale: boolean }>('tft_file', { path }),
  tftTier: (patch: string, region: string, tier: TftBracket) => invoke<{ data: TftTierData; stale: boolean }>('tft_tier', { patch, region, tier }),
  quitApp: () => invoke<void>('quit_app'),
};
