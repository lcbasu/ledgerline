import type { SarvamExtractResult } from "../core/normalise";
import data from "./fixtures.json";

export interface Fixture {
  id: string;
  sha256: string;
  file: string;
  language: string;
  /** false = synthetic (built from the sample's layout); true = a recorded real Sarvam response. */
  recorded: boolean;
  response: SarvamExtractResult;
}

const FIXTURES: Fixture[] = Object.entries(data as Record<string, Omit<Fixture, "id">>).map(([id, f]) => ({ id, ...f }));

export const fixtureBySha = (sha: string): Fixture | null => FIXTURES.find((f) => f.sha256 === sha) ?? null;
export const fixtureById = (id: string): Fixture | null => FIXTURES.find((f) => f.id === id) ?? null;
export const allFixtures = (): Fixture[] => FIXTURES;
