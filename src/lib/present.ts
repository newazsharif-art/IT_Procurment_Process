import type { PendingItem, ActivityWithTitle } from "./views";

/** Strip server-only fields before handing data to client components. */
export const toPending = (items: PendingItem[]) =>
  items.map((i) => ({ key: i.sr.requestId, title: i.title, subtitle: i.subtitle, chips: i.chips, action: i.action, since: i.since }));

export const toActivity = (items: ActivityWithTitle[]) =>
  items.map((a) => ({ at: a.at, actorName: a.actorName, actorType: a.actorType, action: a.action, comment: a.comment, title: a.title }));
