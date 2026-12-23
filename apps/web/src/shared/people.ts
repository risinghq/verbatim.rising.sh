export const ROLES = ["tutor", "student"] as const;
export type Role = (typeof ROLES)[number];

export type Partner = {
  id: string;
  name: string;
  /** The Google profile photo URL, or null to show initials. */
  picture: string | null;
  role: Role | null;
};

/** Who sent an invite, and the role accepting it gives the viewer. */
export type InvitePreview = { inviter: { name: string; role: Role }; role: Role };

export type Me = {
  id: string;
  name: string;
  email: string;
  role: Role | null;
  /** Whether the person has agreed to be recorded in lessons. */
  seenRoomNotice: boolean;
  inviteCode: string | null;
  partner: Partner | null;
  picture: string | null;
  /** Lessons from a past partnership stay readable after the pair splits. */
  hasLessons: boolean;
  /** Review cards due now for a student; 0 for a tutor. */
  dueCards: number;
  /** Whether the pair's lesson room or Meet call is open now; false without a partner. */
  roomOpen: boolean;
};

export const MAX_NAME_LENGTH = 80;

/** What a guest link shows before joining. `open` is false once the lesson has ended. */
export type GuestInvite = { tutorName: string; open: boolean };
