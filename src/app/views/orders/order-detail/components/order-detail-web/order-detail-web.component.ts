import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
  CustomDimension,
  formatPieceDimensions,
  parsePieceDimensions,
} from '../../../../../core/services/order-pieces.service';
import type { Order, OrderPiece, PieceChanges } from '../../../../../core/services/order.service';

/** A single labelled dimension chip of a piece (e.g. `a` / `0.4m`). */
interface PieceDimension {
  label: string;
  value: string;
}

/** Piece enriched with the values needed by the card template. */
interface PieceView {
  piece: OrderPiece;
  initials: string;
  dimensions: PieceDimension[];
  lineTotal: number;
}

/** A dimension field of the edit popup; the value is kept as typed so decimals can use a comma. */
interface DimensionField {
  key: string;
  text: string;
}

/** Edited values of a piece, emitted when the edit popup is saved. */
export interface PieceEdit {
  pieceId: string;
  changes: PieceChanges;
}

/**
 * Presentation component for the selected order's detail.
 * Renders the order's pieces and summary, mirroring the
 * `Order Details` mockup.
 */
@Component({
  selector: 'app-order-detail-web',
  imports: [TranslatePipe, DecimalPipe],
  templateUrl: './order-detail-web.component.html',
  styleUrl: './order-detail-web.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderDetailWebComponent {
  /** Order currently displayed in the detail view. */
  readonly order = input<Order | undefined>(undefined);

  /** Pieces that belong to the displayed order. */
  readonly pieces = input<OrderPiece[]>([]);

  /** Computes the area, in m², of one unit of a piece from its edited dimensions. */
  readonly calculateUnitArea =
    input.required<(piece: OrderPiece, dimensions: CustomDimension[]) => number>();

  /** Resolves the image shown for a piece in the edit popup. */
  readonly pieceImage = input.required<(piece: OrderPiece) => string>();

  /** Emitted when the user clicks the back button. */
  readonly goBack = output<void>();

  /** Emitted when the user wants to add pieces to the order. */
  readonly addPiece = output<void>();

  /** Emitted when the user marks the order as "ordered". */
  readonly markAsOrdered = output<void>();

  /** Emitted when the user confirms deleting the order. */
  readonly deleteOrder = output<void>();

  /** Emitted with the piece id when the user deletes a piece. */
  readonly deletePiece = output<string>();

  /** Emitted with the edited values when the user saves the edit popup. */
  readonly savePiece = output<PieceEdit>();

  /** Whether the delete confirmation modal is open. */
  readonly isDeleteModalOpen = signal(false);

  /** Identifier of the piece shown in the edit popup, or `null` when the popup is closed. */
  protected readonly editingPieceId = signal<string | null>(null);

  /** Piece shown in the edit popup, resolved from the current pieces so it never goes stale. */
  protected readonly editingPiece = computed(
    () => this.pieces().find((piece) => piece.id === this.editingPieceId()) ?? null,
  );

  /** Dimension fields of the popup; pre-filled from the piece each time it is opened. */
  protected readonly editFields = linkedSignal<DimensionField[]>(() =>
    parsePieceDimensions(this.editingPiece()?.dimensions ?? '').map(({ key, value }) => ({
      key,
      text: String(value).replace('.', ','),
    })),
  );

  /** Quantity of the popup; pre-filled from the piece each time it is opened. */
  protected readonly editQuantity = linkedSignal(() => this.editingPiece()?.quantity ?? 1);

  /** Dimensions parsed from the popup fields, in meters. */
  private readonly editDimensions = computed<CustomDimension[]>(() =>
    this.editFields().map(({ key, text }) => ({ key, value: this.parseNumber(text) })),
  );

  /** Area, in m², of one unit of the piece being edited. */
  protected readonly editUnitArea = computed(() => {
    const piece = this.editingPiece();
    return piece ? this.calculateUnitArea()(piece, this.editDimensions()) : 0;
  });

  /** Area, in m², of every unit of the piece being edited. */
  protected readonly editTotalArea = computed(() => this.editUnitArea() * this.editQuantity());

  /** Whether the displayed order has already been marked as "ordered". */
  readonly isOrdered = computed(() => this.order()?.status === 'completed');

  /** Pieces enriched with initials, parsed dimension chips and line totals. */
  readonly pieceViews = computed<PieceView[]>(() =>
    this.pieces().map((piece) => ({
      piece,
      initials: piece.name.slice(0, 2).toUpperCase(),
      dimensions: piece.dimensions.split(',').map((part) => {
        const [label, value] = part.split(':').map((text) => text.trim());
        return { label, value: value ?? '' };
      }),
      lineTotal: piece.unitArea * piece.quantity,
    })),
  );

  /** Total material area, in square meters, across every piece. */
  readonly totalMaterial = computed(() =>
    this.pieceViews().reduce((total, view) => total + view.lineTotal, 0),
  );

  /**
   * Forwards the back action to the smart parent.
   * @returns {void}
   */
  protected onBack(): void {
    this.goBack.emit();
  }

  /**
   * Forwards the add-piece action to the smart parent.
   * @returns {void}
   */
  protected onAddPiece(): void {
    this.addPiece.emit();
  }

  /**
   * Forwards the mark-as-ordered action to the smart parent.
   * @returns {void}
   */
  protected onMarkAsOrdered(): void {
    this.markAsOrdered.emit();
  }

  /**
   * Forwards the piece deletion to the smart parent.
   * @param {string} pieceId - Unique identifier of the piece to delete.
   * @returns {void}
   */
  protected onDeletePiece(pieceId: string): void {
    this.deletePiece.emit(pieceId);
  }

  /**
   * Opens the edit popup for a piece.
   * @param {string} pieceId - Unique identifier of the piece to edit.
   * @returns {void}
   */
  protected openEditPiece(pieceId: string): void {
    this.editingPieceId.set(pieceId);
  }

  /**
   * Closes the edit popup without saving.
   * @returns {void}
   */
  protected closeEditPiece(): void {
    this.editingPieceId.set(null);
  }

  /**
   * Stores the typed text of a dimension of the popup.
   * @param {string} key - Key of the edited dimension.
   * @param {Event} event - Input event of the dimension field.
   * @returns {void}
   */
  protected onEditDimensionInput(key: string, event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.editFields.update((rows) => rows.map((row) => (row.key === key ? { ...row, text } : row)));
  }

  /**
   * Changes the popup quantity by a delta, never going below one unit.
   * @param {number} delta - Units to add (positive) or remove (negative).
   * @returns {void}
   */
  protected adjustEditQuantity(delta: number): void {
    this.editQuantity.update((current) => Math.max(1, current + delta));
  }

  /**
   * Sets the quantity typed in the popup, never going below one unit.
   * @param {Event} event - Change event of the quantity field.
   * @returns {void}
   */
  protected onEditQuantityChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Math.max(1, Math.floor(input.valueAsNumber) || 1);
    this.editQuantity.set(value);
    input.value = String(value);
  }

  /**
   * Emits the edited values of the piece and closes the popup.
   * @returns {void}
   */
  protected saveEditPiece(): void {
    const piece = this.editingPiece();
    if (!piece) return;
    this.savePiece.emit({
      pieceId: piece.id,
      changes: {
        dimensions: formatPieceDimensions(this.editDimensions()),
        unitArea: this.editUnitArea(),
        quantity: this.editQuantity(),
      },
    });
    this.closeEditPiece();
  }

  /**
   * Deletes the piece shown in the popup and closes it.
   * @returns {void}
   */
  protected deleteEditingPiece(): void {
    const piece = this.editingPiece();
    if (!piece) return;
    this.deletePiece.emit(piece.id);
    this.closeEditPiece();
  }

  /**
   * Converts typed text (comma or dot decimals) to a non-negative number.
   * @param {string} text - Text typed by the user.
   * @returns {number} The parsed number, or `0` when invalid.
   */
  private parseNumber(text: string): number {
    const value = parseFloat(text.replace(',', '.'));
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  /**
   * Opens the delete confirmation modal.
   * @returns {void}
   */
  protected requestDeleteOrder(): void {
    this.isDeleteModalOpen.set(true);
  }

  /**
   * Closes the delete confirmation modal without deleting.
   * @returns {void}
   */
  protected cancelDeleteOrder(): void {
    this.isDeleteModalOpen.set(false);
  }

  /**
   * Confirms the order deletion and forwards it to the smart parent.
   * @returns {void}
   */
  protected confirmDeleteOrder(): void {
    this.isDeleteModalOpen.set(false);
    this.deleteOrder.emit();
  }
}
