import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { IonContent, IonFooter, IonHeader, IonToolbar } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import {
  CustomDimension,
  formatPieceDimensions,
  parsePieceDimensions,
} from '../../../../../core/services/order-pieces.service';
import type { OrderPiece, PieceChanges } from '../../../../../core/services/order.service';

/** A dimension field of the form; the value is kept as typed so decimals can use a comma. */
interface DimensionField {
  key: string;
  text: string;
}

/**
 * Mobile presentation component of the "Edit piece" view, mirroring the
 * `Edit Piece` mockup: image, piece info, quantity, dimensions and area summary.
 */
@Component({
  selector: 'app-edit-piece-mobile',
  imports: [IonContent, IonFooter, IonHeader, IonToolbar, TranslatePipe, DecimalPipe],
  templateUrl: './edit-piece-mobile.component.html',
  styleUrl: './edit-piece-mobile.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditPieceMobileComponent {
  /** Piece being edited. */
  readonly piece = input.required<OrderPiece>();

  /** Image shown for the piece. */
  readonly imageUrl = input.required<string>();

  /** Computes the area, in m², of one unit from the edited dimensions. */
  readonly calculateUnitArea = input.required<(dimensions: CustomDimension[]) => number>();

  /** Emitted when the user leaves the view without saving. */
  readonly cancelled = output<void>();

  /** Emitted with the edited values when the user saves. */
  readonly save = output<PieceChanges>();

  /** Emitted when the user deletes the piece. */
  readonly deletePiece = output<void>();

  /** Dimension fields; initialized from the piece and kept locally while editing. */
  protected readonly fields = linkedSignal<DimensionField[]>(() =>
    parsePieceDimensions(this.piece().dimensions).map(({ key, value }) => ({
      key,
      text: String(value).replace('.', ','),
    })),
  );

  /** Quantity of units; initialized from the piece and kept locally while editing. */
  protected readonly quantity = linkedSignal(() => this.piece().quantity);

  /** Dimensions parsed from the fields, in meters. */
  private readonly dimensions = computed<CustomDimension[]>(() =>
    this.fields().map(({ key, text }) => ({ key, value: this.parseNumber(text) })),
  );

  /** Area, in m², of one unit. */
  protected readonly unitArea = computed(() => this.calculateUnitArea()(this.dimensions()));

  /** Area, in m², of every unit. */
  protected readonly totalArea = computed(() => this.unitArea() * this.quantity());

  /**
   * Stores the typed text of a dimension.
   * @param {string} key - Key of the edited dimension.
   * @param {Event} event - Input event of the dimension field.
   * @returns {void}
   */
  protected onDimensionInput(key: string, event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.fields.update((rows) => rows.map((row) => (row.key === key ? { ...row, text } : row)));
  }

  /**
   * Changes the quantity by a delta, never going below one unit.
   * @param {number} delta - Units to add (positive) or remove (negative).
   * @returns {void}
   */
  protected adjustQuantity(delta: number): void {
    this.quantity.update((current) => Math.max(1, current + delta));
  }

  /**
   * Sets the quantity typed by the user, never going below one unit.
   * @param {Event} event - Change event of the quantity field.
   * @returns {void}
   */
  protected onQuantityChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Math.max(1, Math.floor(input.valueAsNumber) || 1);
    this.quantity.set(value);
    input.value = String(value);
  }

  /**
   * Emits the edited dimensions, unit area and quantity.
   * @returns {void}
   */
  protected onSave(): void {
    this.save.emit({
      dimensions: formatPieceDimensions(this.dimensions()),
      unitArea: this.unitArea(),
      quantity: this.quantity(),
    });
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
}
