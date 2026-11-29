import { text, timestamp } from "drizzle-orm/pg-core";

import { DEFAULT_CURRENCY } from "@workspace/shared/constants";
import { generateId } from "@workspace/shared/utils";

/** Column helpers shared by every Vybe schema file. */

export const pk = () => text().primaryKey().$defaultFn(generateId);

/** All Vybe timestamps are `timestamptz` (instants). Display uses the listing time zone. */
export const tstz = () => timestamp({ withTimezone: true });

export const createdAt = () => tstz().notNull().defaultNow();

export const updatedAt = () =>
  tstz()
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** ISO 4217 code. Money columns next to it are integer minor units (halalas). */
export const currency = () => text().notNull().default(DEFAULT_CURRENCY);
