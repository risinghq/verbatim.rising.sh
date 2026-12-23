import type { Question } from "../shared/interview";

export type PracticeQuestion = Pick<Question, "id" | "topic" | "difficulty" | "prompt">;

/** Questions to practise with before the tutor has written any. */
export const STARTER_QUESTIONS: PracticeQuestion[] = [
  {
    id: "starter-introduce-yourself",
    topic: "behavioral",
    difficulty: "easy",
    prompt: "Tell me about yourself and the work you do now.",
  },
  {
    id: "starter-disagreement",
    topic: "behavioral",
    difficulty: "medium",
    prompt: "Tell me about a time you disagreed with a teammate. How did you settle it?",
  },
  {
    id: "starter-failure",
    topic: "behavioral",
    difficulty: "hard",
    prompt:
      "Describe a project that went wrong. What was your part in it, and what would you do differently?",
  },
  {
    id: "starter-page-load",
    topic: "fundamentals",
    difficulty: "easy",
    prompt: "What happens between typing a web address and seeing the page?",
  },
  {
    id: "starter-process-thread",
    topic: "fundamentals",
    difficulty: "medium",
    prompt: "What is the difference between a process and a thread? When would you use each?",
  },
  {
    id: "starter-transactions",
    topic: "fundamentals",
    difficulty: "hard",
    prompt: "Two people buy the last ticket at the same moment. How does a database keep the result correct?",
  },
  {
    id: "starter-array-hash-map",
    topic: "algorithms",
    difficulty: "easy",
    prompt: "When would you choose a hash map over an array, and what does it cost you?",
  },
  {
    id: "starter-first-repeat",
    topic: "algorithms",
    difficulty: "medium",
    prompt:
      "How would you find the first character that repeats in a long string? Say how fast your answer is.",
  },
  {
    id: "starter-top-searches",
    topic: "algorithms",
    difficulty: "hard",
    prompt:
      "How would you keep the ten most common searches up to date when the data is too large for memory?",
  },
  {
    id: "starter-cache",
    topic: "system-design",
    difficulty: "easy",
    prompt: "What is a cache, and what can go wrong when you add one?",
  },
  {
    id: "starter-link-shortener",
    topic: "system-design",
    difficulty: "medium",
    prompt: "Design a service that shortens links. Start with what it stores.",
  },
  {
    id: "starter-chat",
    topic: "system-design",
    difficulty: "hard",
    prompt: "Design a group chat that keeps messages in order when people lose their connection.",
  },
];
