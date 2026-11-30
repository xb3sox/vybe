"use client";

import dynamic from "next/dynamic";

/*
 * Header widgets that only members see. A static import from the server header would
 * put them (auth client, API client, dropdown menu) in every visitor's first load, since
 * a route ships all the client components its server tree imports. Behind `dynamic`,
 * they are separate chunks, fetched only when the server renders them for a member.
 */
export const NotificationBell = dynamic(() =>
  import("~/modules/notifications/bell").then((mod) => mod.NotificationBell),
);

export const MessagesLink = dynamic(() =>
  import("~/modules/messages/unread-badge").then((mod) => mod.MessagesLink),
);

export const UserMenu = dynamic(() =>
  import("./user-menu").then((mod) => mod.UserMenu),
);
