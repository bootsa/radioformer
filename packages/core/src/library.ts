import type { Station } from './station.ts';

/** Read access to the station library, as needed by the radio protocols. */
export interface LibraryReader {
  /** All stations, sorted by name. */
  listStations(): Station[];
  getStation(id: number): Station | null;
  /** The station that stands in for a station of the radio's original directory. */
  getStationByDirectoryId(directoryId: string): Station | null;
}
