// ---------- shared DTOs (parsed, JSON-string fields expanded) ----------

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
  avatarColor: string;
  bio: string | null;
  city: string | null;
  country: string | null;
  interests: string[];
  languages: string[];
  isHost: boolean;
  accountType: string;
  status: string;
  rating: number;
  reviewCount: number;
  responseRate: number;
  createdAt: string;
  // [R67] email-verification + one-time-welcome milestones (null = not yet):
  // register no longer signs the user in, so the login branch reads
  // welcomeSeenAt for the moved welcome step and the navbar nudge reads
  // emailVerifiedAt for the resend prompt
  emailVerifiedAt: string | null;
  welcomeSeenAt: string | null;
}

export interface HostSummary {
  id: string;
  name: string;
  avatarColor: string;
  bio: string | null;
  city: string | null;
  country: string | null;
  rating: number;
  reviewCount: number;
  isHost: boolean;
  accountType: string;
  languages: string[];
  responseRate: number;
  createdAt: string;
}

export interface ExperienceDTO {
  id: string;
  hostId: string;
  title: string;
  tagline: string;
  description: string;
  category: string;
  tags: string[];
  city: string;
  country: string;
  lat: number;
  lng: number;
  meetingPoint: string | null;
  price: number;
  durationMins: number;
  maxGuests: number;
  minGuests: number;
  images: string[];
  highlights: string[];
  included: string[];
  toBring: string[];
  status: string;
  featured: boolean;
  rating: number;
  reviewCount: number;
  popularity: number;
  viewCount: number;
  bookingCount: number;
  createdAt: string;
  host?: HostSummary;
  nextSlotAt?: string | null;
  spotsLeftNext?: number | null;
}

export interface SlotDTO {
  id: string;
  experienceId: string;
  startAt: string;
  spotsTotal: number;
  spotsLeft: number;
  status: string;
}

export interface ReviewDTO {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  author: HostSummary;
}

export interface BookingDTO {
  id: string;
  code: string;
  status: string;
  guests: number;
  unitPrice: number;
  subtotal: number;
  serviceFee: number;
  totalAmount: number;
  refundAmount: number;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  experience: {
    id: string;
    title: string;
    images: string[];
    city: string;
    country: string;
    category: string;
    durationMins: number;
    lat: number;
    lng: number;
  };
  // per backend contract: serializeBooking emits `slot: { id, startAt, status, spotsLeft } | null`
  // (spotsLeft [B-9]: shared remaining seats for the trips amend-dialog cap)
  slot?: { id: string; startAt: string; status?: string; spotsLeft?: number } | null;
  host: HostSummary;
  review?: { id: string; rating: number; comment: string } | null;
  payment?: {
    cardBrand: string;
    cardLast4: string;
    transactionId: string;
    status: string;
    refundAmount: number;
  } | null;
}

export interface ConversationDTO {
  id: string;
  partner: HostSummary;
  experience: { id: string; title: string; images: string[] } | null;
  lastMessage: string | null;
  lastMessageAt: string;
  unread: number;
  // [A4-M3/R64] additive list/thread envelope fields (optional-tolerant for
  // older payloads): my-side archive state + whether I blocked the partner.
  // The REVERSE direction (partner blocked me) is never exposed by the API —
  // it only ever manifests as the 403 on send/conversation-start.
  archived?: boolean;
  blockedByMe?: boolean;
}

export interface MessageDTO {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
}

export interface CommunityDTO {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  tags: string[];
  memberCount: number;
  joined?: boolean;
  // community-detail payload: post ids the signed-in user has liked
  likedIds?: string[];
}

// [B-1/R31] slim card payload attached to a community post (serializer:
// serializeExperienceCard — only APPROVED listings can be attached)
export interface ExperienceCardDTO {
  id: string;
  title: string;
  city: string;
  country: string;
  price: number;
  durationMins: number;
  image: string | null;
  rating: number;
  reviewCount: number;
}

export interface PostDTO {
  id: string;
  body: string;
  likes: number;
  createdAt: string;
  author: HostSummary;
  communityId: string;
  experience?: ExperienceCardDTO | null;
}

// [B-1/R31] /api/communities/suggest — booking-success "find your crew" rows
export interface CommunitySuggestionDTO extends CommunityDTO {
  matchedTags: string[];
  mentionsCity: boolean;
  score: number;
}

// [B-2/R32] one row of a community's member grid (lean — grid payload only)
export interface CommunityMemberDTO {
  id: string;
  name: string;
  avatarColor: string;
  joinedAt: string; // ISO timestamp
}

export interface CommunityMembersPageDTO {
  members: CommunityMemberDTO[];
  total: number;
  page: number;
  hasMore: boolean;
}

export interface NotificationDTO {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface PayoutDTO {
  id: string;
  amount: number;
  method: string;
  status: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HostStats {
  totalEarnings: number;
  pendingPayout: number;
  paidPayout: number;
  upcomingBookings: number;
  upcomingGuests: number;
  totalBookings: number;
  avgRating: number;
  reviewCount: number;
  activeListings: number;
  pendingListings: number;
  revenueByMonth: { month: string; revenue: number; bookings: number }[];
  occupancyRate: number;
  // [B-18/R51] real reply stats computed from message pairs — null = no
  // inquiry history yet (the UI shows "New host"/"—"), never a fabricated %
  responseRate: number | null;
  medianReplyMins: number | null;
  // [B-20/R51] views→bookings conversion + raw counters (null = no views yet)
  bookingConversion: number | null;
  totalViews: number;
  netBookings: number;
}

export interface AdminStats {
  users: number;
  hosts: number;
  businesses: number;
  suspendedUsers: number;
  experiences: number;
  pendingExperiences: number;
  bookings: number;
  gmv: number;
  revenue: number; // service fees
  refunds: number;
  openReports: number;
  signupsByMonth: { month: string; count: number }[];
  bookingsByMonth: { month: string; bookings: number; gmv: number }[];
}

export interface ReportDTO {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string | null;
  status: string;
  createdAt: string;
  reporter: { id: string; name: string; avatarColor: string };
  targetPreview: string | null;
}

// ---------- api envelope ----------
export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}
