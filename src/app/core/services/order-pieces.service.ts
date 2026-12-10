import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Observable, concat, map, of, tap, toArray } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  CustomDimension,
  OrderPiece,
  OrderService,
  PartMaterial,
  formatPieceDimensions,
  parsePieceDimensions,
} from './order.service';

export { formatPieceDimensions, parsePieceDimensions };
export type { CustomDimension };

/** Generic duct diagram shown when a piece has no photo or catalog image. */
const DEFAULT_PIECE_IMAGE_URL =
  'https://storage.googleapis.com/uxpilot-auth.appspot.com/sEWnQFIddwexzW8x4EotJztDRD22%2Fa5462eca-78f2-4056-9c02-33b19c2d982c.png';

/** Number of catalog parts revealed by each "load more" step. */
const PAGE_SIZE = 5;

/** Simulated latency, in milliseconds, of the mock "load more" request. */
const LOAD_MORE_DELAY_MS = 400;

/** Maximum length of the `search` parameter accepted by `listPieceDefinitions`. */
const MAX_SEARCH_LENGTH = 200;

/** Origin filter of the catalog (`predefined` query parameter). */
export type PieceTypeFilter = 'all' | 'predefined' | 'custom';

/** Identifier of a sort option of the catalog. */
export type PieceSortId =
  | 'default'
  | 'name_asc'
  | 'name_desc'
  | 'created_desc'
  | 'created_asc'
  | 'updated_desc'
  | 'predefined_first'
  | 'archived_desc';

/** Selectable option of the catalog filter or sort menus. */
export interface PieceMenuOption<T extends string> {
  id: T;
  /** Translation key of the option label. */
  labelKey: string;
}

/** Options of the "type" filter, mapped to the `predefined` query parameter. */
export const PIECE_TYPE_FILTER_OPTIONS: readonly PieceMenuOption<PieceTypeFilter>[] = [
  { id: 'all', labelKey: 'ORDERS.ADD_PIECES.FILTER_ALL' },
  { id: 'predefined', labelKey: 'ORDERS.ADD_PIECES.FILTER_PREDEFINED' },
  { id: 'custom', labelKey: 'ORDERS.ADD_PIECES.FILTER_CUSTOM' },
];

/** Options of the sort menu, mapped to the `sort_by` / `sort_order` query parameters. */
export const PIECE_SORT_OPTIONS: readonly PieceMenuOption<PieceSortId>[] = [
  { id: 'default', labelKey: 'ORDERS.ADD_PIECES.SORT_DEFAULT' },
  { id: 'name_asc', labelKey: 'ORDERS.ADD_PIECES.SORT_NAME_ASC' },
  { id: 'name_desc', labelKey: 'ORDERS.ADD_PIECES.SORT_NAME_DESC' },
  { id: 'created_desc', labelKey: 'ORDERS.ADD_PIECES.SORT_CREATED_DESC' },
  { id: 'created_asc', labelKey: 'ORDERS.ADD_PIECES.SORT_CREATED_ASC' },
  { id: 'updated_desc', labelKey: 'ORDERS.ADD_PIECES.SORT_UPDATED_DESC' },
  { id: 'predefined_first', labelKey: 'ORDERS.ADD_PIECES.SORT_PREDEFINED_FIRST' },
  { id: 'archived_desc', labelKey: 'ORDERS.ADD_PIECES.SORT_ARCHIVED_DESC' },
];

/** `sort_by` / `sort_order` pair sent to the API for each sort option (`default` sends none). */
const SORT_PARAMS: Record<
  Exclude<PieceSortId, 'default'>,
  { sortBy: string; sortOrder: 'asc' | 'desc' }
> = {
  name_asc: { sortBy: 'name', sortOrder: 'asc' },
  name_desc: { sortBy: 'name', sortOrder: 'desc' },
  created_desc: { sortBy: 'created_at', sortOrder: 'desc' },
  created_asc: { sortBy: 'created_at', sortOrder: 'asc' },
  updated_desc: { sortBy: 'updated_at', sortOrder: 'desc' },
  predefined_first: { sortBy: 'predefined', sortOrder: 'desc' },
  archived_desc: { sortBy: 'archived_at', sortOrder: 'desc' },
};

/** Search, filter and sort selection applied to `listPieceDefinitions`. */
export interface PieceCatalogQuery {
  search: string;
  type: PieceTypeFilter;
  includeArchived: boolean;
  sort: PieceSortId;
}

/**
 * Builds the `listPieceDefinitions` query parameters, omitting empty or unset ones.
 * @param {PieceCatalogQuery} query - Selected search, filter and sort.
 * @param {number} page - Page number to request (1-based).
 * @param {number} pageSize - Number of definitions per page (max 100).
 * @returns {HttpParams} The query parameters.
 */
export function buildPieceDefinitionParams(
  query: PieceCatalogQuery,
  page: number,
  pageSize: number,
): HttpParams {
  let params = new HttpParams().set('page', page.toString()).set('page_size', pageSize.toString());

  const search = query.search.trim().slice(0, MAX_SEARCH_LENGTH);
  if (search) params = params.set('search', search);
  if (query.type !== 'all') params = params.set('predefined', query.type === 'predefined');
  if (query.includeArchived) params = params.set('include_archived', true);
  if (query.sort !== 'default') {
    const { sortBy, sortOrder } = SORT_PARAMS[query.sort];
    params = params.set('sort_by', sortBy).set('sort_order', sortOrder);
  }
  return params;
}

/** Measurement values keyed by the dimension key (e.g. `{ a: 0.4, b: 0.3 }`). */
export type DimensionValues = Record<string, number>;

/** Measurement edited by the user in the add-part form. */
export interface DimensionChange {
  /** Key of the edited dimension. */
  key: string;

  /** New value, in meters. */
  value: number;
}

/** Data collected by the "new part" form. */
export interface NewPartPayload {
  /** Name of the custom part. */
  name: string;

  /** Free-text notes describing the part. */
  notes: string;

  /** Material the part is made of. */
  material: PartMaterial;

  /** Photo of the part as a URL or data URL, if one was taken. */
  photoUrl: string | null;

  /** Measurements of the part. */
  dimensions: CustomDimension[];

  /** Number of units to add to the order. */
  quantity: number;
}

/** Measurements a new custom part starts with, as shown in the design mockups. */
export const DEFAULT_CUSTOM_DIMENSIONS: readonly CustomDimension[] = [
  { key: 'a', value: 0.4 },
  { key: 'b', value: 0.3 },
  { key: 'L', value: 2 },
];

/** Keys offered, in order, when the user adds a dimension to a custom part. */
const CUSTOM_DIMENSION_KEYS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'L', 'R', 'D'];

/**
 * Rounds an area to two decimals, the precision shown in the UI.
 * @param {number} area - Area in m².
 * @returns {number} Area rounded to two decimals.
 */
export function roundArea(area: number): number {
  return Math.round(area * 100) / 100;
}

/**
 * Estimates the material area, in m², of one unit of a custom part.
 * Uses the rectangular duct surface `2·(a+b)·L` when those dimensions exist and
 * otherwise the product of every dimension (a flat-surface approximation).
 * @param {CustomDimension[]} dimensions - Measurements of the part, in meters.
 * @returns {number} Estimated area of one unit in m².
 */
export function calculateCustomPartArea(dimensions: CustomDimension[]): number {
  if (dimensions.length === 0) return 0;
  const byKey = Object.fromEntries(dimensions.map(({ key, value }) => [key, value]));
  if ('a' in byKey && 'b' in byKey && 'L' in byKey) {
    return 2 * (byKey['a'] + byKey['b']) * byKey['L'];
  }
  return dimensions.reduce((product, { value }) => product * value, 1);
}

/**
 * Picks the next dimension key that is not used yet.
 * @param {string[]} usedKeys - Keys already present in the part.
 * @returns {string | undefined} The next free key, or `undefined` when none is left.
 */
export function nextDimensionKey(usedKeys: string[]): string | undefined {
  return CUSTOM_DIMENSION_KEYS.find((key) => !usedKeys.includes(key));
}

/** Definition of one editable measurement of a catalog part. */
export interface PartDimension {
  /** Short key used in the dimensions summary (e.g. `a`, `R`, `L`). */
  key: string;

  /** Label shown above the input (e.g. "Lado A"). */
  label: string;

  /** Default value, in meters. */
  defaultValue: number;
}

/** A part of the inventory that can be added to an order. */
export interface CatalogPart {
  /** Unique catalog identifier. */
  id: string;

  /** Catalog code (e.g. `CO-001`). */
  code: string;

  /** Display name of the part. */
  name: string;

  /** Two-letter badge shown on the card. */
  initials: string;

  /** Short description of the part. */
  description: string;

  /** Technical drawing of the part, or `null` when none is available. */
  imageUrl: string | null;

  /** Measurements the user can edit before adding the part. */
  dimensions: PartDimension[];

  /** Whether the part was created by the user through the "new part" form. */
  isCustom?: boolean;

  /** Material of a custom part. */
  material?: PartMaterial;

  /** Computes the material area, in m², of one unit from the given measurements. */
  areaOf: (values: DimensionValues) => number;
}

/** Shape of a piece definition as returned by the API (`PieceDefinitionResponse`). */
interface PieceDefinitionApiResponse {
  id: string;
  name: string;
  image_url: string;
  thumbnail_url: string;
  dimension_schema: string[];
  predefined: boolean;
  archived_at?: string | null;
}

/** Shape of the paginated list returned by `listPieceDefinitions`. */
interface PaginatedPieceDefinitionApiResponse {
  data: PieceDefinitionApiResponse[];
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
}

/**
 * Resolves an image path returned by the API (e.g. `/v1/files/...`) against the API origin.
 * @param {string} path - Image path returned by the API; empty when no image was uploaded.
 * @returns {string | null} Absolute image URL, or `null` when there is no image.
 */
function resolveApiImageUrl(path: string): string | null {
  return path ? new URL(path, environment.apiUrl).href : null;
}

/**
 * Converts a data URL (as produced by the photo picker) into a Blob.
 * @param {string} dataUrl - Data URL of the image.
 * @returns {Blob | null} The decoded image, or `null` when the value is not a data URL.
 */
function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:([^;,]+)(;base64)?,(.*)$/.exec(dataUrl);
  if (!match) return null;
  const [, mimeType, base64, data] = match;
  const binary = base64 ? atob(data) : decodeURIComponent(data);
  return new Blob([Uint8Array.from(binary, (char) => char.charCodeAt(0))], { type: mimeType });
}

/**
 * Maps an API piece definition to a catalog part.
 * @param {PieceDefinitionApiResponse} definition - Piece definition returned by the API.
 * @returns {CatalogPart} The catalog part, keyed by the definition's dimension labels.
 */
function mapPieceDefinition(definition: PieceDefinitionApiResponse): CatalogPart {
  // The API gives no default values and the backend only accepts positive dimensions, so every
  // dimension starts at 1 (editable by the user).
  const dimensions: PartDimension[] = definition.dimension_schema.map((label) => ({
    key: label,
    label,
    defaultValue: 1,
  }));

  return {
    id: definition.id,
    // TODO(api): PieceDefinitionResponse has no catalog code nor description.
    code: '',
    name: definition.name,
    initials: definition.name.slice(0, 2).toUpperCase(),
    description: '',
    imageUrl: resolveApiImageUrl(definition.thumbnail_url || definition.image_url),
    dimensions,
    isCustom: !definition.predefined,
    // TODO(api): the area formula of a definition is not exposed; flat-surface approximation used.
    /**
     * Estimates the surface area using the definition's dimensions.
     * @param {Record<string, number>} values - Dimension values by key.
     * @returns {number} Estimated area in square meters.
     */
    areaOf: (values) =>
      calculateCustomPartArea(dimensions.map(({ key }) => ({ key, value: values[key] ?? 0 }))),
  };
}

/**
 * State and calculations for the "Add pieces to an order" feature.
 * Holds the catalog search, the part being configured and the pieces drafted for
 * the order, and commits them to the API through `OrderService` on confirmation.
 */
@Injectable({ providedIn: 'root' })
export class OrderPiecesService {
  private readonly http = inject(HttpClient);
  private readonly orderService = inject(OrderService);

  /** Counter used to build unique ids for drafted pieces and custom parts. */
  private draftCounter = 0;

  /** Order the current draft belongs to, or `null` when there is no draft. */
  private draftOrderId: string | null = null;

  /** Piece definitions (loaded with `loadCatalog`) the user picks parts from. */
  readonly catalog = signal<CatalogPart[]>([]);

  /** Text typed in the search box. */
  readonly searchTerm = signal('');

  /** Origin filter selected in the filter menu. */
  readonly typeFilter = signal<PieceTypeFilter>('all');

  /** Whether archived piece definitions are included. */
  readonly includeArchived = signal(false);

  /** Sort option selected in the sort menu. */
  readonly sortId = signal<PieceSortId>('default');

  /** Search, filter and sort sent to `listPieceDefinitions`; a change requires reloading the catalog. */
  readonly catalogQuery = computed<PieceCatalogQuery>(() => ({
    search: this.searchTerm(),
    type: this.typeFilter(),
    includeArchived: this.includeArchived(),
    sort: this.sortId(),
  }));

  /** Number of (filtered) parts currently revealed. */
  readonly visibleCount = signal(PAGE_SIZE);

  /** Whether the mock "load more" request is in flight. */
  readonly isLoadingMore = signal(false);

  /** Part currently being configured, or `null` when no part is selected. */
  readonly selectedPart = signal<CatalogPart | null>(null);

  /** Measurements entered for the selected part. */
  readonly dimensionValues = signal<DimensionValues>({});

  /** Number of units entered for the selected part. */
  readonly quantity = signal(1);

  /** Pieces drafted for the order and not yet committed. */
  readonly addedPieces = signal<OrderPiece[]>([]);

  /** Catalog parts matching the search, filter and sort (applied by the API). */
  readonly filteredParts = computed(() => this.catalog());

  /** Filtered parts revealed so far. */
  readonly visibleParts = computed(() => this.filteredParts().slice(0, this.visibleCount()));

  /** Whether more filtered parts can be revealed. */
  readonly canLoadMore = computed(() => this.filteredParts().length > this.visibleCount());

  /** Material area, in m², of one unit of the selected part. */
  readonly unitArea = computed(() => {
    const part = this.selectedPart();
    return part ? roundArea(part.areaOf(this.dimensionValues())) : 0;
  });

  /** Estimated material area, in m², of the selected part for the chosen quantity. */
  readonly estimatedTotalArea = computed(() =>
    this.calculateTotalArea(this.unitArea(), this.quantity()),
  );

  /** Material area, in m², of every drafted piece. */
  readonly addedTotalArea = computed(() =>
    this.addedPieces().reduce(
      (total, piece) => total + this.calculateTotalArea(piece.unitArea, piece.quantity),
      0,
    ),
  );

  /**
   * Restarts the pagination whenever the search, filter or sort changes.
   */
  constructor() {
    effect(() => {
      this.catalogQuery();
      untracked(() => this.visibleCount.set(PAGE_SIZE));
    });
  }

  /**
   * Loads the piece definitions through `GET /piece-definitions` (`listPieceDefinitions`) and
   * replaces the catalog with them, applying the current search, filter and sort. Requests the
   * maximum page size (100) so the list covers the whole catalog.
   * @param {number} page - Page number to request (1-based).
   * @param {number} pageSize - Number of definitions per page (max 100).
   * @returns {Observable<CatalogPart[]>} Stream emitting the loaded catalog parts.
   */
  loadCatalog(page = 1, pageSize = 100): Observable<CatalogPart[]> {
    const params = buildPieceDefinitionParams(this.catalogQuery(), page, pageSize);

    return this.http
      .get<PaginatedPieceDefinitionApiResponse>(`${environment.apiUrl}/piece-definitions`, {
        params,
      })
      .pipe(
        map((response) => response.data.map((definition) => mapPieceDefinition(definition))),
        tap((parts) => this.catalog.set(parts)),
      );
  }

  /**
   * Computes the total material area for a quantity of identical units.
   * @param {number} unitArea - Area, in m², of one unit.
   * @param {number} quantity - Number of units.
   * @returns {number} Total area in m².
   */
  calculateTotalArea(unitArea: number, quantity: number): number {
    return roundArea(unitArea * quantity);
  }

  /**
   * Updates the catalog search text.
   * @param {string} term - Text typed by the user.
   * @returns {void}
   */
  setSearchTerm(term: string): void {
    this.searchTerm.set(term);
  }

  /**
   * Updates the origin filter of the catalog.
   * @param {PieceTypeFilter} type - Selected filter.
   * @returns {void}
   */
  setTypeFilter(type: PieceTypeFilter): void {
    this.typeFilter.set(type);
  }

  /**
   * Toggles whether archived piece definitions are listed.
   * @returns {void}
   */
  toggleIncludeArchived(): void {
    this.includeArchived.update((value) => !value);
  }

  /**
   * Updates the sort order of the catalog.
   * @param {PieceSortId} sort - Selected sort option.
   * @returns {void}
   */
  setSort(sort: PieceSortId): void {
    this.sortId.set(sort);
  }

  /**
   * Reveals the next page of catalog parts after a simulated request delay.
   * @returns {void}
   */
  loadMore(): void {
    if (this.isLoadingMore() || !this.canLoadMore()) return;
    this.isLoadingMore.set(true);
    setTimeout(() => {
      this.visibleCount.update((count) => count + PAGE_SIZE);
      this.isLoadingMore.set(false);
    }, LOAD_MORE_DELAY_MS);
  }

  /**
   * Selects a catalog part and loads its default measurements and a quantity of one.
   * @param {string} partId - Identifier of the catalog part to configure.
   * @returns {void}
   */
  selectPart(partId: string): void {
    const part = this.catalog().find((candidate) => candidate.id === partId);
    if (!part) return;
    this.selectedPart.set(part);
    this.dimensionValues.set(
      Object.fromEntries(
        part.dimensions.map((dimension) => [dimension.key, dimension.defaultValue]),
      ),
    );
    this.quantity.set(1);
  }

  /**
   * Clears the selected part without adding it.
   * @returns {void}
   */
  clearSelection(): void {
    this.selectedPart.set(null);
  }

  /**
   * Sets one measurement of the selected part, ignoring negative or invalid numbers.
   * @param {string} key - Dimension key (e.g. `a`).
   * @param {number} value - New value in meters.
   * @returns {void}
   */
  setDimension(key: string, value: number): void {
    const safeValue = Number.isFinite(value) && value > 0 ? value : 0;
    this.dimensionValues.update((values) => ({ ...values, [key]: safeValue }));
  }

  /**
   * Changes the quantity by a delta, never going below one unit.
   * @param {number} delta - Units to add (positive) or remove (negative).
   * @returns {void}
   */
  adjustQuantity(delta: number): void {
    this.quantity.update((current) => Math.max(1, current + delta));
  }

  /**
   * Drafts the configured part as a piece of the given order and closes the selection.
   * @param {string} orderId - Identifier of the order receiving the piece.
   * @returns {OrderPiece | undefined} The drafted piece, or `undefined` when nothing is selected
   * or a dimension is not positive (the API rejects those).
   */
  addPiece(orderId: string): OrderPiece | undefined {
    const part = this.selectedPart();
    if (!part) return undefined;

    const values = this.dimensionValues();
    if (part.dimensions.some(({ key }) => !(values[key] > 0))) return undefined;
    const piece: OrderPiece = {
      id: `piece-draft-${Date.now()}-${++this.draftCounter}`,
      orderId,
      definitionId: part.id,
      name: part.name,
      description: part.description,
      dimensions: part.dimensions.map(({ key }) => `${key}: ${values[key]}m`).join(', '),
      unitArea: this.unitArea(),
      quantity: this.quantity(),
      status: 'pending',
    };
    this.addedPieces.update((pieces) => [...pieces, piece]);
    this.clearSelection();
    return piece;
  }

  /**
   * Removes a drafted piece.
   * @param {string} pieceId - Identifier of the drafted piece to remove.
   * @returns {void}
   */
  removePiece(pieceId: string): void {
    this.addedPieces.update((pieces) => pieces.filter((piece) => piece.id !== pieceId));
  }

  /**
   * Creates every drafted piece in its order through `OrderService.createPiece`, one request at
   * a time. Each piece leaves the draft as soon as it is created, so a retry after a failure only
   * sends the remaining ones; the draft is reset once all of them succeed. The caller must
   * subscribe for the requests to fire.
   * @returns {Observable<OrderPiece[]>} Stream emitting the created pieces.
   */
  commitToOrder(): Observable<OrderPiece[]> {
    const drafts = this.addedPieces();
    if (drafts.length === 0) return of([]);

    return concat(
      ...drafts.map((draft) =>
        this.orderService
          .createPiece(draft.orderId, draft)
          .pipe(tap(() => this.removePiece(draft.id))),
      ),
    ).pipe(
      toArray(),
      tap(() => this.reset()),
    );
  }

  /**
   * Resolves the image shown for a piece: its own photo, the image of the catalog
   * part with the same name, or a generic duct diagram.
   * @param {OrderPiece} piece - Piece to resolve the image for.
   * @returns {string} URL or data URL of the image.
   */
  getPieceImage(piece: OrderPiece): string {
    return (
      piece.photoUrl ??
      this.catalog().find((part) => part.name === piece.name)?.imageUrl ??
      DEFAULT_PIECE_IMAGE_URL
    );
  }

  /**
   * Recalculates the unit area of an existing piece after its dimensions change.
   * The result scales the piece's stored unit area by the ratio between the new and
   * the original surface, so unchanged dimensions always give back the stored area.
   * @param {OrderPiece} piece - Piece being edited.
   * @param {CustomDimension[]} dimensions - Edited dimensions, in meters.
   * @returns {number} Area, in m², of one unit.
   */
  calculatePieceUnitArea(piece: OrderPiece, dimensions: CustomDimension[]): number {
    const part = this.catalog().find((candidate) => candidate.name === piece.name);
    /**
     * Computes the surface for the given dimensions.
     * @param {CustomDimension[]} rows - Dimension values.
     * @returns {number} The calculated surface area.
     */
    const surface = (rows: CustomDimension[]): number => {
      const values = Object.fromEntries(rows.map(({ key, value }) => [key, value]));
      return part && part.dimensions.every(({ key }) => key in values)
        ? part.areaOf(values)
        : rows.reduce((product, { value }) => product * value, rows.length > 0 ? 1 : 0);
    };

    const originalSurface = surface(parsePieceDimensions(piece.dimensions));
    return roundArea(
      originalSurface > 0
        ? (piece.unitArea * surface(dimensions)) / originalSurface
        : surface(dimensions),
    );
  }

  /**
   * Starts a draft for an order, discarding any draft left over from another order.
   * @param {string} orderId - Identifier of the order receiving the pieces.
   * @returns {void}
   */
  startDraft(orderId: string): void {
    if (this.draftOrderId !== orderId) this.reset();
    this.draftOrderId = orderId;
  }

  /**
   * Creates a custom part through `POST /piece-definitions` (`createPieceDefinition`, multipart),
   * makes it available in the catalog and drafts it as a piece of the order once the request
   * succeeds. The caller must subscribe for the request to fire.
   * @param {string} orderId - Identifier of the order receiving the piece.
   * @param {NewPartPayload} payload - Data collected by the form.
   * @returns {Observable<OrderPiece>} Stream emitting the drafted piece.
   */
  addCustomPart(orderId: string, payload: NewPartPayload): Observable<OrderPiece> {
    const name = payload.name.trim();
    const notes = payload.notes.trim();
    const unitArea = roundArea(calculateCustomPartArea(payload.dimensions));

    const formData = new FormData();
    formData.append(
      'data',
      JSON.stringify({
        name,
        dimension_schema: payload.dimensions.map(({ key }) => key),
        // TODO(api): `notes` and `material` are not in CreatePieceDefinitionRequest; do not send until confirmed.
        // description: notes,
        // material: payload.material,
      }),
    );
    const image = payload.photoUrl ? dataUrlToBlob(payload.photoUrl) : null;
    if (image) formData.append('image', image, `part.${image.type.split('/')[1] ?? 'png'}`);

    return this.http
      .post<PieceDefinitionApiResponse>(`${environment.apiUrl}/piece-definitions`, formData)
      .pipe(
        map((definition) => {
          const id = ++this.draftCounter;
          const part: CatalogPart = {
            ...mapPieceDefinition(definition),
            code: `PC-${String(id).padStart(3, '0')}`,
            description: notes || name,
            imageUrl: payload.photoUrl ?? resolveApiImageUrl(definition.image_url),
            dimensions: payload.dimensions.map(({ key, value }) => ({
              key,
              label: key,
              defaultValue: value,
            })),
            isCustom: true,
            material: payload.material,
            /**
             * Estimates the custom part's surface area.
             * @param {Record<string, number>} values - Dimension values by key.
             * @returns {number} Estimated area in square meters.
             */
            areaOf: (values) =>
              calculateCustomPartArea(
                payload.dimensions.map(({ key }) => ({ key, value: values[key] })),
              ),
          };
          this.catalog.update((parts) => [part, ...parts]);

          const piece: OrderPiece = {
            id: `piece-draft-${Date.now()}-${id}`,
            orderId,
            definitionId: definition.id,
            name,
            description: part.description,
            dimensions: formatPieceDimensions(payload.dimensions),
            unitArea,
            quantity: Math.max(1, payload.quantity),
            status: 'pending',
            material: payload.material,
            ...(payload.photoUrl ? { photoUrl: payload.photoUrl } : {}),
          };
          this.addedPieces.update((pieces) => [...pieces, piece]);
          return piece;
        }),
      );
  }

  /**
   * Restores the initial state: no search, filter, sort, selection or drafted pieces.
   * @returns {void}
   */
  reset(): void {
    this.draftOrderId = null;
    this.searchTerm.set('');
    this.typeFilter.set('all');
    this.includeArchived.set(false);
    this.sortId.set('default');
    this.visibleCount.set(PAGE_SIZE);
    this.isLoadingMore.set(false);
    this.selectedPart.set(null);
    this.dimensionValues.set({});
    this.quantity.set(1);
    this.addedPieces.set([]);
  }
}
