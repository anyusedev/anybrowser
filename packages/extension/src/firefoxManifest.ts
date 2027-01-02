import type { ChromeBackground } from './safariManifest.ts';

export interface FirefoxBackground {
  scripts: string[];
  type?: string;
}

export interface GeckoSettings {
  id: string;
  strict_min_version: string;
  data_collection_permissions: { required: string[]; optional?: string[] };
}

export interface FirefoxSidebar {
  default_panel: string;
  open_at_install: boolean;
}

interface ChromeManifest {
  background: ChromeBackground;
  permissions?: string[];
  side_panel?: { default_path: string };
}

export const FIREFOX_ADDON_ID = 'anybrowser@anyuse.dev';
export const FIREFOX_DESCRIPTION = '__MSG_welcomeLedeFirefox__';
export const FIREFOX_MIN_VERSION = '140.0';
export const FIREFOX_UNSUPPORTED_PERMISSIONS = ['debugger', 'readingList', 'sidePanel'];
export const FIREFOX_EXTRA_PERMISSIONS = ['scripting'];
export const FIREFOX_HOST_PERMISSIONS = ['<all_urls>'];
export const FIREFOX_EXTENSION_PAGES_CSP = "script-src 'self'";
export const FIREFOX_REQUIRED_DATA_COLLECTION = ['browsingActivity', 'bookmarksInfo'];
export const CHROME_ONLY_MANIFEST_KEYS = ['externally_connectable', 'minimum_chrome_version', 'side_panel'];

type FirefoxManifest<M> = Omit<M, 'background' | 'externally_connectable' | 'minimum_chrome_version' | 'side_panel'> & {
  description: string;
  background: FirefoxBackground;
  permissions: string[];
  host_permissions: string[];
  content_security_policy: { extension_pages: string };
  browser_specific_settings: { gecko: GeckoSettings };
  sidebar_action?: FirefoxSidebar;
};

export function firefoxManifest<M extends ChromeManifest>(manifest: M): FirefoxManifest<M> {
  const { background, ...rest } = manifest;
  const kept = Object.fromEntries(Object.entries(rest).filter(([key]) => !CHROME_ONLY_MANIFEST_KEYS.includes(key))) as Omit<
    M,
    'background' | 'externally_connectable' | 'minimum_chrome_version' | 'side_panel'
  >;
  const supported = (manifest.permissions ?? []).filter((permission) => !FIREFOX_UNSUPPORTED_PERMISSIONS.includes(permission));
  return {
    ...kept,
    description: FIREFOX_DESCRIPTION,
    background: { scripts: [background.service_worker], ...(background.type !== undefined && { type: background.type }) },
    permissions: [...new Set([...supported, ...FIREFOX_EXTRA_PERMISSIONS])],
    host_permissions: FIREFOX_HOST_PERMISSIONS,
    content_security_policy: { extension_pages: FIREFOX_EXTENSION_PAGES_CSP },
    browser_specific_settings: {
      gecko: {
        id: FIREFOX_ADDON_ID,
        strict_min_version: FIREFOX_MIN_VERSION,
        data_collection_permissions: { required: FIREFOX_REQUIRED_DATA_COLLECTION },
      },
    },
    ...(manifest.side_panel && { sidebar_action: { default_panel: manifest.side_panel.default_path, open_at_install: false } }),
  };
}
