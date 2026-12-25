import type { Role } from "../../src/shared/people.ts";

export type SeedPerson = {
  id: string;
  name: string;
  /** What this person's screens show. `/as` lists it. */
  state: string;
  role?: Role;
  partnerId?: string;
  inviteCode?: string;
  /** They were told once that the room records. */
  knowsRoom?: boolean;
  deleted?: boolean;
};

export const people: SeedPerson[] = [
  { id: "nora", name: "Nora Quispe", state: "Just signed up: no role and no partner" },
  {
    id: "teo",
    name: "Teo Ramos",
    state: "Tutor whose invite nobody has accepted",
    role: "tutor",
    inviteCode: "seed-invite",
  },
  {
    id: "ana",
    name: "Ana Torres",
    state: "Tutor, paired today, no lessons",
    role: "tutor",
    partnerId: "ben",
  },
  {
    id: "ben",
    name: "Ben Salas",
    state: "Student, paired today, no lessons",
    role: "student",
    partnerId: "ana",
  },
  {
    id: "carla",
    name: "Carla Díaz",
    state: "Tutor with one planned lesson",
    role: "tutor",
    partnerId: "diego",
  },
  {
    id: "diego",
    name: "Diego Luna",
    state: "Student with one planned lesson",
    role: "student",
    partnerId: "carla",
  },
  {
    id: "elena",
    name: "Elena Montgomery-Villanueva",
    state: "Tutor after months of lessons",
    role: "tutor",
    partnerId: "max",
    knowsRoom: true,
  },
  {
    id: "max",
    name: "Maximiliano Fernández-Bustamante",
    state: "Student after months of lessons, with cards due",
    role: "student",
    partnerId: "elena",
    knowsRoom: true,
  },
  { id: "hugo", name: "Hugo Paz", state: "Tutor with a call open", role: "tutor", partnerId: "ines" },
  {
    id: "ines",
    name: "Inés Rojas",
    state: "Student with a call open, nothing due",
    role: "student",
    partnerId: "hugo",
  },
  { id: "jon", name: "Jon Vega", state: "Student whose tutor deleted their account", role: "student" },
  { id: "gone", name: "Former tutor", state: "", role: "tutor", deleted: true },
];
