import { atom } from 'jotai';
import type { BookJournal } from '../types/journal';

export const journalsAtom = atom<BookJournal[]>([]);
