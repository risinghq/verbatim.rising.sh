export const roomTitle = (partner: { name: string } | null | undefined) =>
  partner ? `Lesson with ${partner.name}` : "Lesson room";
