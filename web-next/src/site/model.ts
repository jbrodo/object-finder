// Reuse the current dashboard's validation and section matching so both versions
// accept the same saved models during the migration.
// @ts-expect-error The legacy JavaScript module is not yet typed.
import { parseSiteModel as parseLegacy, unitsOfBlock as legacyUnitsOfBlock } from '../../../web/site-model.js'

export type Point = [number, number]
export type Block = { id: string; label: string; section: string; floors: number; roof: 'flat' | 'hip'; footprint: Point[]; roofBase: Point[] | null }
export type Room = { label: string; kind: 'box' | 'cantina' | 'tecnico'; outline: Point[] }
export type SiteModel = { version: 1; floorHeight: number; lot: Point[] | null; blocks: Block[]; paths: Point[][]; garage: { label: string; outline: Point[]; lanes: Point[][]; ramp: Point[] | null; rooms: Room[] } | null }
export function parseSiteModel(input: unknown): SiteModel { return parseLegacy(input) as SiteModel }
export function unitsOfBlock<T extends { section: string | null }>(block: Block, units: T[]): T[] { return legacyUnitsOfBlock(block, units) as T[] }
