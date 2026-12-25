/** The page before a lesson starts. */
export const roomTitle = (partner: { name: string } | null | undefined) =>
  partner ? `Lesson with ${partner.name}` : "Lesson room";

/** The bar of a running lesson, which shares its width with the lesson's controls. */
export const callTitle = (partner: { name: string } | null | undefined) => partner?.name ?? "Lesson room";
