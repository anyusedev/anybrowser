const COLOR = '#2563eb';
const REMOTE = '↗';
const MAX_COUNT = 99;

export class ToolbarBadge {
  private unread = 0;
  private remote = false;

  showUnread(count: number) {
    this.unread = count;
    this.draw();
  }

  showRemote(connected: boolean) {
    if (this.remote === connected) return;
    this.remote = connected;
    this.draw();
  }

  private draw() {
    const text = this.unread ? String(Math.min(this.unread, MAX_COUNT)) : this.remote ? REMOTE : '';
    void chrome.action.setBadgeText({ text }).catch(() => undefined);
    if (text) void chrome.action.setBadgeBackgroundColor({ color: COLOR }).catch(() => undefined);
  }
}
