import type { Language } from "../../shared/lesson";

/**
 * Common words that belong to one language only. Words both languages write
 * the same way ("a", "no", "me", "son", "solo") are left out, so they cannot
 * tip a line.
 */
const SPANISH = new Set(
  (
    "de la que el en y los se del las un por con una su para es al lo como pero sus le ya este " +
    "porque esta entre cuando muy sin sobre hasta hay donde quien desde todo nos durante todos " +
    "uno les ni otros ese eso ante ellos esto antes algunos unos yo otro otras otra tanto esa " +
    "estos mucho quienes nada muchos cual poco ella estar estas algo nosotros mi mis te ti tu " +
    "tus ellas bueno entonces pues vale claro bien gracias hola ahora aqui decir dice digo tengo " +
    "tiene tienes hacer puedes puedo quiero sea era fue estoy estas esta osea creo"
  ).split(" "),
);
const ENGLISH = new Set(
  (
    "the be to of and in that have i it for not on with he as you do at this but his by from they " +
    "we say her she or an will my one all would there their what so up out if about who get which " +
    "go when make can like just him know take is are was were it's don't i'm you're that's how " +
    "good think right yeah yes okay ok well very really because could should did does said word " +
    "words mean means english spanish sentence again sorry thanks thank let's here where why " +
    "something some any your our them then than been has had into more also"
  ).split(" "),
);
/** Letters English never writes. */
const SPANISH_LETTERS = /[áéíóúñ¿¡]/;

/**
 * The language a line is spoken in, judged from its words. Whisper transcribes
 * a whole lesson in one language setting, so it cannot say which line switched.
 * Null when the line has no telling word or both languages count the same.
 */
export function lineLanguage(text: string): Language | null {
  let spanish = 0;
  let english = 0;
  for (const raw of text.toLowerCase().split(/\s+/)) {
    const word = raw.replace(/^[^\p{L}']+|[^\p{L}']+$/gu, "");
    if (word === "") continue;
    if (SPANISH_LETTERS.test(raw) || SPANISH.has(word)) spanish += 1;
    else if (ENGLISH.has(word)) english += 1;
  }
  if (spanish === english) return null;
  return spanish > english ? "es" : "en";
}
