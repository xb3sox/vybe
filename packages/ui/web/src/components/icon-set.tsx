/**
 * Single icons for client components that every page loads (shell, cards, booking panel).
 * Reaching for `Icons.X` in a client component ships the whole `Icons` map (about 25 KB
 * gzipped); these named re-exports keep only what is used. They are the same lucide
 * components as in `Icons`, so the markup is identical. Server components keep `Icons`.
 */
export {
  ArrowUpRight,
  Check,
  Compass,
  Flag,
  Globe2,
  Heart,
  MessageCircle,
  Minus,
  Moon,
  Plus,
  Star,
  Sun,
  SunMoon,
  Ticket,
  UserRound,
} from "lucide-react";
