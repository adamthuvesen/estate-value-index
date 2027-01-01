import type { Point } from "../vasastan";
export interface Neighbourhood {
  id: string;
  name: string;
  label: Point;
  ring: Point[];
  note: string;
  aliases?: string[];
  color?: string;
}
export interface DistrictMap {
  municipality?: string;
  id: string;
  name: string;
  zones: Neighbourhood[];
  roads: [string, Point[]][];
  water?: Point[][];
  parks?: Point[][];
  stations?: [string, number, number][];
  aliases?: string[];
}
