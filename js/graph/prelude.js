  "use strict";
  /* Shared state, DOM refs, and startup guards. */

  const DATA_URL = "data/home-graph-tools.json?v=122";
  const CATS_URL = "data/home-categories.json";
  const DESC_URL = "data/tool-descriptions.json?v=2";

  const COLORS = {
    bg: "#fafafa",
    grid: "rgba(24, 24, 27, 0.045)",
    link: "#d4d4d8",
    linkDim: "#ececee",
    node: "#3f3f46",
    nodeDim: "#d4d4d8",
    hub: "#27272a",
    hubDim: "#c4c4c8",
    label: "#3f3f46",
    labelDim: "#a1a1aa",
    match: "#18181b",
  };

  // Device profile, refreshed on resize / orientation / pointer type
  let isMobile = false;
  let isCoarse = false;
  let isLandscapeCompact = false;
  let OVERVIEW_TOOLS_MIN = 8;
  let OVERVIEW_TOOLS_MAX = 36;
  let FOCUS_TOOLS_CAP = 64;
  let SEARCH_TOOLS_CAP = 72;
  let FOCUS_CAM_MIN_K = 0.65;
  let SOFT_BOUND = 4200;
  let PARALLAX_MAX = 18;
  const FOCUS_CAM_PUNCH = 1;
  const ESC_HOLD_MS = 1000;
  const FADE_OTHER = 0.1;
  const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
  const LIVE_ALPHA = 0.024;
  const DRAG_RELEASE_ALPHA = 0.55;
  const SETTINGS_KEY = "fut-graph-settings";

  const canvas = document.getElementById("graphCanvas");
  const stage = document.getElementById("graphStage");
  const searchWrap = document.getElementById("graphSearchWrap");
  const searchForm = document.getElementById("homeSearchForm");
  const searchInput = document.getElementById("homeSearch");
  const searchClear = document.getElementById("homeSearchClear");
  const toolsToggle = document.getElementById("graphToolsToggle");
  const iconsToggle = document.getElementById("graphIconsToggle");
  const graphControlsEl = document.getElementById("graphControls");
  const filtersPanel = document.getElementById("graphFiltersPanel");
  const filtersBtn = document.getElementById("graphFiltersBtn");
  const filtersCountEl = document.getElementById("graphFiltersCount");
  const kindFilterInputs = Array.from(
    document.querySelectorAll(".graph-controls input[data-kind]")
  );
  const priceFilterInputs = Array.from(
    document.querySelectorAll(".graph-controls input[data-price]")
  );
  const hintEl = document.getElementById("graphHint");
  const focusHintEl = document.getElementById("graphFocusHint");
  const focusHintTextEl = document.getElementById("graphFocusHintText");
  const backBtn = document.getElementById("graphBackBtn");
  const catBackBtn = document.getElementById("graphCatBack");
  const escRingEl = document.getElementById("graphEscRing");
  const escRingProgress = document.getElementById("graphEscRingProgress");
  const announceEl = document.getElementById("graphAnnounce");
  const catInfoEl = document.getElementById("graphCatInfo");
  const catInfoTitleEl = document.getElementById("graphCatInfoTitle");
  const catInfoBlurbEl = document.getElementById("graphCatInfoBlurb");
  const catInfoTagsEl = document.getElementById("graphCatInfoTags");
  const toolTipEl = document.getElementById("graphToolTip");
  const toolTipTitleEl = document.getElementById("graphToolTipTitle");
  const toolTipDescEl = document.getElementById("graphToolTipDesc");
  const toolTipAboutEl = document.getElementById("graphToolTipAbout");
  const toolTipTagsEl = document.getElementById("graphToolTipTags");

  if (!canvas || typeof d3 === "undefined") {
    setGraphHintMessage("Could not load graph engine.");
    return;
  }

  let ctx = canvas.getContext("2d", { alpha: false });
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  /** @type {object[]} */
  let nodes = [];
  /** @type {object[]} */
  let links = [];
  /** @type {Map<string, object>} */
  const nodeById = new Map();
  /** @type {Map<string, object[]>} */
  const toolsBySlug = new Map();
  /** @type {Map<string, object>} */
  const categoryMetaBySlug = new Map();
  /** @type {Map<string, Set<string>>} */
  const overviewToolIdsBySlug = new Map();

  let simulation = null;
  let zoomBehavior = null;
  let transform = d3.zoomIdentity;
  let width = 0;
  let height = 0;
  let focusedSlug = null;
  let searchQuery = "";
  let hideTools = false;
  let hideToolsChosen = false;
  let showIcons = true;
  /** Frame gaps while icons are on. A long slow run turns icons off. */
  const iconLagSamples = [];
  let iconLagReadyAt = 0;
  let iconLagLastAt = 0;
  /** @type {Map<string, {status: string, img: HTMLImageElement|null, url: string}>} */
  const iconCache = new Map();
  /** @type {Set<string>} */
  const localIconIds = new Set();
  /** @type {Set<string>} */
  const iconQueued = new Set();
  let iconInFlight = 0;
  let ICON_MAX_INFLIGHT = 4;
  let sceneCanvas = null;
  let sceneCtx = null;
  let sceneDirty = true;
  const ICON_LOAD_TIMEOUT_LOCAL_MS = 900;
  const ICON_LOAD_TIMEOUT_REMOTE_MS = 1400;
  const ICON_CACHE_MAX = 360;
  let iconRenderScheduled = false;
  let iconPrefetchTick = 0;
  let iconGen = 0;
  let rafRunning = false;
  /** @type {HTMLImageElement|null} */
  let atlasImg = null;
  /** @type {Map<string, {x:number,y:number}>} */
  const atlasMap = new Map();
  let atlasCell = 24;
  let atlasCols = 1;
  let atlasReady = false;
  /** Round copy of the atlas. Drawing this needs no per-icon clip. */
  let atlasRound = null;
  const roundSources = new WeakSet();
  const roundIconCache = new WeakMap();
  let iconPlate = null;
  let iconPlateCtx = null;
  let iconPlateKey = "";
  let iconPlateOriginX = 0;
  let iconPlateOriginY = 0;
  let iconPlateWorldW = 1;
  let iconPlateWorldH = 1;
  let iconPlateScale = 1;
  let iconPlateK = 1;
  const plateNodes = [];
  const plateReadyIds = new Set();
  let viewEnterItems = [];
  // Prefer atlas for everything; remotes only if atlas missed
  let allowRemoteIcons = false;
  /** @type {string[]} */
  let iconQueueLocal = [];
  /** @type {string[]} */
  let iconQueueRemote = [];
  /** @type {Set<string>} */
  let activeKinds = new Set();
  let activePrices = new Set();
  /** @type {Map<string, string>} */
  const toolDescriptions = new Map();
  /** @type {Set<string>} */
  let matchIds = new Set();
  /** @type {Set<string>} */
  let matchSlugs = new Set();
  /** @type {Set<string>} */
  let searchRevealIds = new Set();
  let hovered = null;
  let needsRender = true;
  let escTimer = null;
  let escHoldStart = 0;
  let escRaf = null;
  let pointerMoved = false;
  let pointerStart = null;
  let lastInteractAt = 0;
  let draggingNode = null;
  let dragMoved = false;
  let suppressClickUntil = 0;
  let mouseNormX = 0;
  let mouseNormY = 0;
  let mouseOnStage = false;
  let parallaxX = 0;
  let parallaxY = 0;
  let targetParallaxX = 0;
  let targetParallaxY = 0;
  let longPressTimer = null;
  let tipHideTimer = null;
  let focusHistoryPushed = false;
  let focusAnimToken = 0;
  let focusPendingSlug = null;
  let exitingFocus = false;
  let exitVisual = 0;
  let exitLeaveSlug = null;
  /** @type {d3.ZoomTransform | null} */
  let preFocusTransform = null;
  let searchDocked = false;
  let searchDockTimer = null;
  let layoutSpreadX = 1200;
  let layoutSpreadY = 800;
  let introActive = false;
  let introToken = 0;
  let kindMorph = null;

