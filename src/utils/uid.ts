// DHIS2 UID: /^[a-zA-Z][a-zA-Z0-9]{10}$/. Same generator as dhis2-app-skeleton's src/utils/uid.ts.
const asciiLetters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const asciiLettersAndNumbers = asciiLetters + "0123456789";

const randomCharOf = (chars: string): string =>
    chars.charAt(Math.floor(Math.random() * chars.length));

export const generateUid = (): string =>
    randomCharOf(asciiLetters) +
    Array.from({ length: 10 }, () => randomCharOf(asciiLettersAndNumbers)).join("");
