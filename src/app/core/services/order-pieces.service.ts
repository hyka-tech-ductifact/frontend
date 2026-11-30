import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { OrderPiece, OrderService, PartMaterial } from './order.service';

/** Drawing used by the elbow part, taken from the design mockups. */
const ELBOW_IMAGE_URL =
  'https://storage.googleapis.com/uxpilot-auth.appspot.com/b96a2ca758-85a5ee3ef38d8eb9d15d.png';

/** Generic duct diagram shown when a piece has no photo or catalog image. */
const DEFAULT_PIECE_IMAGE_URL =
  'https://storage.googleapis.com/uxpilot-auth.appspot.com/sEWnQFIddwexzW8x4EotJztDRD22%2Fa5462eca-78f2-4056-9c02-33b19c2d982c.png';

/** Number of catalog parts revealed by each "load more" step. */
const PAGE_SIZE = 5;

/** Simulated latency, in milliseconds, of the mock "load more" request. */
const LOAD_MORE_DELAY_MS = 400;

/** Measurement values keyed by the dimension key (e.g. `{ a: 0.4, b: 0.3 }`). */
export type DimensionValues = Record<string, number>;

/** Measurement edited by the user in the add-part form. */
export interface DimensionChange {
  /** Key of the edited dimension. */
  key: string;

  /** New value, in meters. */
  value: number;
}

/** One measurement row of a custom part. */
export interface CustomDimension {
  /** Short key of the dimension (e.g. `a`, `L`). */
  key: string;

  /** Value in meters. */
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
 * Parses the dimensions summary of a piece (e.g. `a: 0.4m, b: 0.3m`) into rows.
 * @param {string} summary - Dimensions summary stored in the piece.
 * @returns {CustomDimension[]} One row per dimension, with values in meters.
 */
export function parsePieceDimensions(summary: string): CustomDimension[] {
  return summary
    .split(',')
    .map((part) => part.split(':').map((text) => text.trim()))
    .filter(([key]) => key)
    .map(([key, value]) => ({ key, value: parseFloat(value ?? '') || 0 }));
}

/**
 * Builds the dimensions summary of a piece (e.g. `a: 0.4m, b: 0.3m`) from rows.
 * @param {CustomDimension[]} dimensions - Rows with values in meters.
 * @returns {string} Dimensions summary to store in the piece.
 */
export function formatPieceDimensions(dimensions: CustomDimension[]): string {
  return dimensions.map(({ key, value }) => `${key}: ${value}m`).join(', ');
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

/**
 * Creates a mock catalog entry whose initials are derived from its name.
 * @param {Omit<CatalogPart, 'initials'>} part - Catalog entry without its initials.
 * @returns {CatalogPart} The catalog entry including its initials.
 */
function createPart(part: Omit<CatalogPart, 'initials'>): CatalogPart {
  return { ...part, initials: part.name.slice(0, 2).toUpperCase() };
}

/** Mock inventory used as a fallback so the views work without a backend. */
const MOCK_CATALOG: CatalogPart[] = [
  createPart({
    id: 'part-cr-001',
    code: 'CR-001',
    name: 'Conducto Rectangular',
    description: 'Conducto recto de sección rectangular',
    imageUrl: null,
    dimensions: [
      { key: 'a', label: 'Lado A', defaultValue: 0.4 },
      { key: 'b', label: 'Lado B', defaultValue: 0.3 },
      { key: 'L', label: 'Largo', defaultValue: 2 },
    ],
    areaOf: ({ a, b, L }) => 2 * (a + b) * L,
  }),
  createPart({
    id: 'part-co-001',
    code: 'CO-001',
    name: 'Codo 90° Rectangular',
    description: 'Codo rectangular de 90 grados para cambio de dirección.',
    imageUrl: ELBOW_IMAGE_URL,
    dimensions: [
      { key: 'a', label: 'Lado A', defaultValue: 0.4 },
      { key: 'b', label: 'Lado B', defaultValue: 0.3 },
      { key: 'R', label: 'Radio', defaultValue: 0.5 },
    ],
    areaOf: ({ a, b, R }) => 2 * (a + b) * ((Math.PI / 2) * R),
  }),
  createPart({
    id: 'part-cc-001',
    code: 'CC-001',
    name: 'Conducto Circular',
    description: 'Conducto recto de sección circular',
    imageUrl: null,
    dimensions: [
      { key: 'D', label: 'Diámetro', defaultValue: 0.3 },
      { key: 'L', label: 'Largo', defaultValue: 4 },
    ],
    areaOf: ({ D, L }) => Math.PI * D * L,
  }),
  createPart({
    id: 'part-te-001',
    code: 'TE-001',
    name: 'Te Rectangular',
    description: 'Derivación en T para ramales secundarios',
    imageUrl: null,
    dimensions: [
      { key: 'a', label: 'Lado A', defaultValue: 0.4 },
      { key: 'b', label: 'Lado B', defaultValue: 0.3 },
      { key: 'L', label: 'Largo', defaultValue: 0.6 },
    ],
    areaOf: ({ a, b, L }) => 2 * (a + b) * L,
  }),
  createPart({
    id: 'part-rd-001',
    code: 'RD-001',
    name: 'Reducción',
    description: 'Reducción para cambio de sección',
    imageUrl: null,
    dimensions: [
      { key: 'a1', label: 'Lado A1', defaultValue: 0.5 },
      { key: 'a2', label: 'Lado A2', defaultValue: 0.3 },
      { key: 'L', label: 'Largo', defaultValue: 1.5 },
    ],
    areaOf: ({ a1, a2, L }) => (a1 + a2) * L,
  }),
  createPart({
    id: 'part-co-002',
    code: 'CO-002',
    name: 'Codo 45° Rectangular',
    description: 'Codo rectangular de 45 grados',
    imageUrl: null,
    dimensions: [
      { key: 'a', label: 'Lado A', defaultValue: 0.6 },
      { key: 'b', label: 'Lado B', defaultValue: 0.4 },
      { key: 'R', label: 'Radio', defaultValue: 0.6 },
    ],
    areaOf: ({ a, b, R }) => 2 * (a + b) * ((Math.PI / 4) * R),
  }),
  createPart({
    id: 'part-tr-001',
    code: 'TR-001',
    name: 'Transición Rectangular-Circular',
    description: 'Transición entre conducto rectangular y circular',
    imageUrl: null,
    dimensions: [
      { key: 'a', label: 'Lado A', defaultValue: 0.5 },
      { key: 'b', label: 'Lado B', defaultValue: 0.3 },
      { key: 'D', label: 'Diámetro', defaultValue: 0.3 },
    ],
    areaOf: ({ a, b, D }) => (a + b + Math.PI * D) * 0.6,
  }),
  createPart({
    id: 'part-pl-001',
    code: 'PL-001',
    name: 'Plenum de Impulsión',
    description: 'Caja de distribución de aire de impulsión',
    imageUrl: null,
    dimensions: [
      { key: 'a', label: 'Lado A', defaultValue: 0.8 },
      { key: 'b', label: 'Lado B', defaultValue: 0.5 },
      { key: 'h', label: 'Altura', defaultValue: 0.4 },
    ],
    areaOf: ({ a, b, h }) => 2 * (a * b + a * h + b * h),
  }),
  createPart({
    id: 'part-cc-002',
    code: 'CC-002',
    name: 'Codo 90° Circular',
    description: 'Codo circular de 90 grados',
    imageUrl: null,
    dimensions: [
      { key: 'D', label: 'Diámetro', defaultValue: 0.3 },
      { key: 'R', label: 'Radio', defaultValue: 0.45 },
    ],
    areaOf: ({ D, R }) => Math.PI * D * ((Math.PI / 2) * R),
  }),
  createPart({
    id: 'part-rd-002',
    code: 'RD-002',
    name: 'Reducción Excéntrica',
    description: 'Reducción con eje desplazado',
    imageUrl: null,
    dimensions: [
      { key: 'a1', label: 'Lado A1', defaultValue: 0.5 },
      { key: 'a2', label: 'Lado A2', defaultValue: 0.3 },
      { key: 'L', label: 'Largo', defaultValue: 1 },
    ],
    areaOf: ({ a1, a2, L }) => (a1 + a2) * L,
  }),
  createPart({
    id: 'part-te-002',
    code: 'TE-002',
    name: 'Te Circular',
    description: 'Derivación en T de sección circular',
    imageUrl: null,
    dimensions: [
      { key: 'D', label: 'Diámetro', defaultValue: 0.25 },
      { key: 'L', label: 'Largo', defaultValue: 0.8 },
    ],
    areaOf: ({ D, L }) => Math.PI * D * L,
  }),
];

/**
 * Mock-backed state and calculations for the "Add pieces to an order" feature.
 * Holds the catalog search, the part being configured and the pieces drafted for
 * the order, and commits them to `OrderService` on confirmation.
 */
@Injectable({ providedIn: 'root' })
export class OrderPiecesService {
  private readonly orderService = inject(OrderService);

  /** Counter used to build unique ids for drafted pieces and custom parts. */
  private draftCounter = 0;

  /** Order the current draft belongs to, or `null` when there is no draft. */
  private draftOrderId: string | null = null;

  /** Mock inventory the user picks parts from. */
  readonly catalog = signal<CatalogPart[]>(MOCK_CATALOG);

  /** Text typed in the search box. */
  readonly searchTerm = signal('');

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

  /** Catalog parts matching the search term by name, code or initials. */
  readonly filteredParts = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    if (!term) return this.catalog();
    return this.catalog().filter((part) =>
      [part.name, part.code, part.initials].some((text) => text.toLowerCase().includes(term)),
    );
  });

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
   * Restarts the pagination whenever the search term changes.
   */
  constructor() {
    effect(() => {
      this.searchTerm();
      untracked(() => this.visibleCount.set(PAGE_SIZE));
    });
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
   * @returns {OrderPiece | undefined} The drafted piece, or `undefined` when nothing is selected.
   */
  addPiece(orderId: string): OrderPiece | undefined {
    const part = this.selectedPart();
    if (!part) return undefined;

    const values = this.dimensionValues();
    const piece: OrderPiece = {
      id: `piece-draft-${Date.now()}-${++this.draftCounter}`,
      orderId,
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
   * Commits every drafted piece to the order and resets the state.
   * @returns {void}
   */
  commitToOrder(): void {
    this.orderService.addPieces(this.addedPieces());
    this.reset();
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
   * Creates a custom part from the "new part" form, makes it available in the
   * catalog and drafts it as a piece of the order.
   * @param {string} orderId - Identifier of the order receiving the piece.
   * @param {NewPartPayload} payload - Data collected by the form.
   * @returns {OrderPiece} The drafted piece.
   */
  addCustomPart(orderId: string, payload: NewPartPayload): OrderPiece {
    const name = payload.name.trim();
    const notes = payload.notes.trim();
    const id = ++this.draftCounter;
    const unitArea = roundArea(calculateCustomPartArea(payload.dimensions));

    const part: CatalogPart = {
      id: `part-custom-${Date.now()}-${id}`,
      code: `PC-${String(id).padStart(3, '0')}`,
      name,
      initials: name.slice(0, 2).toUpperCase(),
      description: notes || name,
      imageUrl: payload.photoUrl,
      dimensions: payload.dimensions.map(({ key, value }) => ({
        key,
        label: key,
        defaultValue: value,
      })),
      isCustom: true,
      material: payload.material,
      areaOf: (values) =>
        calculateCustomPartArea(payload.dimensions.map(({ key }) => ({ key, value: values[key] }))),
    };
    this.catalog.update((parts) => [part, ...parts]);

    const piece: OrderPiece = {
      id: `piece-draft-${Date.now()}-${id}`,
      orderId,
      name,
      description: part.description,
      dimensions: payload.dimensions.map(({ key, value }) => `${key}: ${value}m`).join(', '),
      unitArea,
      quantity: Math.max(1, payload.quantity),
      status: 'pending',
      material: payload.material,
      ...(payload.photoUrl ? { photoUrl: payload.photoUrl } : {}),
    };
    this.addedPieces.update((pieces) => [...pieces, piece]);
    return piece;
  }

  /**
   * Restores the initial state: no search, selection or drafted pieces.
   * @returns {void}
   */
  reset(): void {
    this.draftOrderId = null;
    this.searchTerm.set('');
    this.visibleCount.set(PAGE_SIZE);
    this.isLoadingMore.set(false);
    this.selectedPart.set(null);
    this.dimensionValues.set({});
    this.quantity.set(1);
    this.addedPieces.set([]);
  }
}
