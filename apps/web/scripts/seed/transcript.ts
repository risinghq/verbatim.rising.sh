import type { AnnotationType } from "../../src/shared/notes.ts";
import type { Role } from "../../src/shared/people.ts";

export type SpokenLine = [speaker: Role, text: string];

export type SeedNote = {
  /** Words of a student line. The note marks their first use in the transcript. */
  words: string;
  type: AnnotationType;
  note: string;
  correction?: string;
  syllables?: string;
};

export const interview: SpokenLine[] = [
  ["tutor", "Hola, Max. ¿Cómo estuvo tu semana?"],
  ["student", "Bien, un poco cansado, pero bien."],
  ["tutor", "Good. Let's switch to English. Tell me about a time you disagreed with a colleague."],
  ["student", "Yes. Last year I work in a payments team, and we have a discussion about the database."],
  ["tutor", "What was the discussion about?"],
  [
    "student",
    "My colleague wanted to move everything in one night, and I was thinking that it was, um, very dangerous because we have like two millions of rows and the library that we used did not support to resume the process if it fails in the middle.",
  ],
  ["tutor", "And how did you show him that?"],
  [
    "student",
    "I did a test in a copy of the database. It took nine hours, so it was not possible to do in one night.",
  ],
  ["tutor", "Nice, a number is always convincing. What did you decide in the end?"],
  ["student", "We decided to do the, um, the migration in two steps, because it was more safe."],
  ["tutor", "What were the two steps?"],
  [
    "student",
    "First we write in the two databases at the same time. Then we compare the results and we change the lectures.",
  ],
  ["tutor", "The reads, you mean."],
  ["student", "Yes, the reads."],
  ["tutor", "What would you do differently today?"],
  ["student", "I would to speak with him before, because he discovered my opinion in the meeting."],
  [
    "tutor",
    "Good reflection. Now a design question. How would you shorten links for a million people a day?",
  ],
  ["student", "I would use a table with the short code and the long link, and a cache in front of it."],
  ["tutor", "Why a cache?"],
  [
    "student",
    "Because the most of the people open the same links. The architecture is more cheap like that.",
  ],
  ["tutor", "What happens when the cache is empty?"],
  [
    "student",
    "It depends of the traffic. The database receive all the requests, so maybe we need to limit them.",
  ],
  ["tutor", "Muy bien. Eso es todo por hoy."],
  ["student", "Gracias, nos vemos el jueves."],
];

export const interviewNotes: SeedNote[] = [
  { words: "I work in", type: "grammar", note: "Last year asks for the past", correction: "I worked on" },
  { words: "um, very dangerous", type: "filler", note: "Pause instead of um", correction: "very risky" },
  {
    words: "two millions of rows",
    type: "grammar",
    note: "No plural and no of after a number",
    correction: "two million rows",
  },
  { words: "library", type: "pronunciation", note: "Stress the first syllable", syllables: "ˈli·brar·y" },
  {
    words: "support to resume",
    type: "grammar",
    note: "Support takes a noun or an -ing form",
    correction: "support resuming",
  },
  { words: "more safe", type: "word-choice", note: "Short adjectives take -er", correction: "safer" },
  { words: "lectures", type: "word-choice", note: "A lecture is a talk", correction: "reads" },
  { words: "I would to speak", type: "grammar", note: "No to after would", correction: "I would speak" },
  {
    words: "a table with the short code",
    type: "interview-structure",
    note: "Ask about traffic and how long links live before you choose storage. The interviewer wants to hear what you would find out first.",
  },
  {
    words: "a cache in front of it",
    type: "technical",
    note: "Say what you evict and when, for example the least recently used links.",
  },
  {
    words: "architecture",
    type: "pronunciation",
    note: "The ch sounds like k",
    syllables: "ˈar·chi·tec·ture",
  },
  { words: "depends of", type: "word-choice", note: "Depend takes on", correction: "depends on" },
];

export const smallTalk: SpokenLine[] = [
  ["tutor", "What did you do last weekend?"],
  ["student", "Yesterday I go to the library with my sister."],
  ["tutor", "What did you read?"],
  ["student", "A book about the history of Peru. It was very interesting."],
];

export const smallTalkNotes: SeedNote[] = [
  { words: "I go to", type: "grammar", note: "Past tense after yesterday", correction: "I went to" },
  { words: "library", type: "pronunciation", note: "Stress the first syllable", syllables: "ˈli·brar·y" },
];

export type SeedTalk = { title: string | null; lines: SpokenLine[]; notes: SeedNote[] };

/** What the pair talked about in the lessons before, each with its own mistakes. */
export const pastTalks: SeedTalk[] = [
  {
    title: "Travel plans",
    lines: [
      ["tutor", "Where are you going in January?"],
      ["student", "I will to go to Cusco with my brother. We never went there before."],
      ["tutor", "How will you get there?"],
      ["student", "By bus, um, because the plane is more expensive in this dates."],
      ["tutor", "¿Cuántas horas son en bus?"],
      ["student", "Como veinte horas, pero el paisaje vale la pena."],
    ],
    notes: [
      { words: "I will to go", type: "grammar", note: "No to after will", correction: "I will go" },
      { words: "um", type: "filler", note: "Pause instead of um" },
      { words: "this dates", type: "grammar", note: "These with a plural", correction: "these dates" },
    ],
  },
  {
    title: "Behavioral questions",
    lines: [
      ["tutor", "Tell me about a deadline you missed."],
      ["student", "In my last job we have a release every month, and one time we did not arrive on time."],
      ["tutor", "What did you tell your manager?"],
      ["student", "I explained him the reason, um, and I proposed to cut one feature."],
      ["tutor", "And what happened?"],
      ["student", "He was agree, and the clients did not notice the difference."],
    ],
    notes: [
      {
        words: "we have a release",
        type: "grammar",
        note: "Your last job is over",
        correction: "we had a release",
      },
      {
        words: "explained him",
        type: "grammar",
        note: "Explain something to someone",
        correction: "explained to him",
      },
      { words: "um", type: "filler", note: "Pause instead of um" },
      { words: "He was agree", type: "word-choice", note: "Agree is a verb", correction: "He agreed" },
    ],
  },
  {
    title: "Reading aloud: a short history of the Panama Canal and the people who built it",
    lines: [
      ["tutor", "Read the first two sentences, slowly."],
      ["student", "The canal joins two oceans. Thousands of workers dug it through the mountains."],
      ["tutor", "Again, the word that starts with th."],
      ["student", "Thousands of workers. Through the mountains."],
    ],
    notes: [
      {
        words: "Thousands",
        type: "pronunciation",
        note: "The tongue touches the teeth",
        syllables: "ˈthou·sands",
      },
      {
        words: "mountains",
        type: "pronunciation",
        note: "Stress the first syllable",
        syllables: "ˈmoun·tains",
      },
    ],
  },
  {
    title: null,
    lines: smallTalk,
    notes: smallTalkNotes,
  },
  {
    title: "Binary search",
    lines: [
      ["tutor", "How do you find a word in a dictionary?"],
      ["student", "I open it in the middle and I compare. If my word is before, I discard the second half."],
      ["tutor", "How many steps is that for a million words?"],
      ["student", "Around twenty, because each step divides the list by two."],
      ["tutor", "Great. What if the list has no order?"],
      ["student", "Then I have to look word for word, and that takes much more time."],
    ],
    notes: [
      { words: "word for word", type: "word-choice", note: "Said of a copy", correction: "one by one" },
    ],
  },
  {
    title: "Phone calls with a bank",
    lines: [
      ["tutor", "Good afternoon, how can I help you?"],
      ["student", "Hello, um, I am calling because I have a charge that I do not recognize."],
      ["tutor", "Can you tell me the amount?"],
      ["student", "Yes, um, it is eighty dollars, from the last Tuesday. I did not do that purchase."],
      ["tutor", "Muy bien. ¿Qué dirías para terminar la llamada?"],
      ["student", "Diría gracias, y pediría un número de reclamo."],
    ],
    notes: [
      { words: "um, I am", type: "filler", note: "Breathe first, then speak" },
      { words: "um, it is", type: "filler", note: "Pause instead of um" },
      { words: "the last Tuesday", type: "grammar", note: "No the before last", correction: "last Tuesday" },
      {
        words: "do that purchase",
        type: "word-choice",
        note: "Purchases are made",
        correction: "make that purchase",
      },
    ],
  },
];
