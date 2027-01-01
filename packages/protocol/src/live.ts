import { z } from 'zod';

export const WATCH_TOOL = 'browser_watch';
export const LIVE_POLL_TOOL = 'browser_live_poll';
export const LIVE_CONTROL_TOOL = 'browser_live_control';
export const LIVE_INPUT_TOOL = 'browser_live_input';
export const LIVE_VIEW_URI = 'ui://anybrowser/live.html';

export const LIVE_WATCH_METHOD = 'live.watch';
export const LIVE_CONTROL_METHOD = 'live.control';
export const LIVE_INPUT_METHOD = 'live.input';
export const liveMethods = [LIVE_WATCH_METHOD, LIVE_CONTROL_METHOD, LIVE_INPUT_METHOD] as const;
export type LiveMethod = (typeof liveMethods)[number];
export const isLiveMethod = (method: string): method is LiveMethod => (liveMethods as readonly string[]).includes(method);

export const liveBrowsers = ['chrome'] as const;

export const MAX_LIVE_WAIT_MS = 10_000;
export const MAX_LIVE_TABS = 6;
export const MAX_LIVE_EVENTS = 100;
export const MAX_LIVE_TEXT_LENGTH = 20_000;
export const MAX_LIVE_FRAME_CHARACTERS = 110_000;

const tabId = z.number().int().nonnegative();

export const liveController = z.enum(['agent', 'user']);
export const livePicture = z.enum(['streaming', 'stopped', 'unavailable']);
export const liveInputType = z.enum(['mouse_move', 'mouse_down', 'mouse_up', 'wheel', 'key', 'text']);

export const liveInputEvent = z.object({
  type: liveInputType,
  x: z.number().optional(),
  y: z.number().optional(),
  button: z.enum(['left', 'middle', 'right']).optional(),
  clickCount: z.number().int().min(0).max(3).optional(),
  deltaX: z.number().optional(),
  deltaY: z.number().optional(),
  key: z.string().min(1).max(40).optional(),
  text: z.string().min(1).max(MAX_LIVE_TEXT_LENGTH).optional(),
  modifiers: z.number().int().min(0).max(15).optional(),
});

export const liveWatchParams = z.object({
  viewer: z.string().min(1).max(100),
  tabIds: z.array(tabId).max(MAX_LIVE_TABS).optional(),
  focusTabId: tabId.optional(),
  restartTabId: tabId.optional(),
  after: z.number().nonnegative().optional(),
  waitMs: z.number().int().min(0).max(MAX_LIVE_WAIT_MS).default(0),
});
export const liveControlParams = z.object({ controller: liveController });
export const liveInputParams = z.object({ tabId, events: z.array(liveInputEvent).min(1).max(MAX_LIVE_EVENTS) });

export const liveTab = z.object({
  id: tabId,
  title: z.string(),
  url: z.string(),
  picture: livePicture,
  agent: z.string().optional(),
  lastUsedAt: z.number().optional(),
});
export const liveFrame = z.object({ tabId, data: z.string(), width: z.number(), height: z.number() });
export const liveUpdate = z.object({
  cursor: z.number(),
  controller: liveController,
  tabs: z.array(liveTab),
  frames: z.array(liveFrame),
});
export const liveControlled = z.object({ controller: liveController });
export const liveDelivered = z.object({ delivered: z.number().int() });

export type LiveController = z.infer<typeof liveController>;
export type LivePicture = z.infer<typeof livePicture>;
export type LiveInputEvent = z.infer<typeof liveInputEvent>;
export type LiveWatchParams = z.output<typeof liveWatchParams>;
export type LiveInputParams = z.output<typeof liveInputParams>;
export type LiveTab = z.infer<typeof liveTab>;
export type LiveFrame = z.infer<typeof liveFrame>;
export type LiveUpdate = z.infer<typeof liveUpdate>;
