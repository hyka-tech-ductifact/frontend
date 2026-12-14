import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, output, signal } from '@angular/core';
import { IonContent, IonFooter, IonHeader, IonToolbar } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import {
  CustomDimension,
  DEFAULT_CUSTOM_DIMENSIONS,
  NewPartPayload,
  calculateCustomPartArea,
  nextDimensionKey,
  roundArea,
} from '../../../../../core/services/order-pieces.service';
import type { PartMaterial } from '../../../../../core/services/order.service';

/**
 * Mobile presentation component of the "New part" form, mirroring the
 * `Nueva Pieza` mockup: photo, basic information, dimensions and live area calculation.
 */
@Component({
  selector: 'app-new-part-mobile',
  imports: [IonContent, IonFooter, IonHeader, IonToolbar, TranslatePipe, DecimalPipe],
  templateUrl: './new-part-mobile.component.html',
  styleUrl: './new-part-mobile.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewPartMobileComponent {
  /** Emitted when the user leaves the form without creating the part. */
  readonly cancelled = output<void>();

  /** Emitted with the form data when the user creates the part. */
  readonly save = output<NewPartPayload>();

  /** Name typed by the user. */
  protected readonly name = signal('');

  /** Notes typed by the user. */
  protected readonly notes = signal('');

  /** Material selected by the user. */
  protected readonly material = signal<PartMaterial>('fiber');

  /** Photo of the part as a data URL, or `null` until one is taken. */
  protected readonly photoUrl = signal<string | null>(null);

  /** Measurements of the part. */
  protected readonly dimensions = signal<CustomDimension[]>(
    DEFAULT_CUSTOM_DIMENSIONS.map((dimension) => ({ ...dimension })),
  );

  /** Number of units to add to the order. */
  protected readonly quantity = signal(1);

  /** Whether the user already tried to create the part. */
  protected readonly submitted = signal(false);

  /** Whether the name is missing after a creation attempt. */
  protected readonly nameInvalid = computed(() => this.submitted() && !this.name().trim());

  /** Whether another dimension can still be added. */
  protected readonly canAddDimension = computed(
    () => nextDimensionKey(this.dimensions().map(({ key }) => key)) !== undefined,
  );

  /** Estimated area, in m², of one unit. */
  protected readonly unitArea = computed(() =>
    roundArea(calculateCustomPartArea(this.dimensions())),
  );

  /** Estimated area, in m², of every unit. */
  protected readonly totalArea = computed(() => roundArea(this.unitArea() * this.quantity()));

  /**
   * Stores the typed name.
   * @param {Event} event - Input event of the name field.
   * @returns {void}
   */
  protected onNameInput(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }

  /**
   * Stores the typed notes.
   * @param {Event} event - Input event of the notes field.
   * @returns {void}
   */
  protected onNotesInput(event: Event): void {
    this.notes.set((event.target as HTMLTextAreaElement).value);
  }

  /**
   * Stores the selected material.
   * @param {Event} event - Change event of the material select.
   * @returns {void}
   */
  protected onMaterialChange(event: Event): void {
    this.material.set((event.target as HTMLSelectElement).value as PartMaterial);
  }

  /**
   * Reads the chosen photo and shows it as the preview.
   * @param {Event} event - Change event of the file input.
   * @returns {void}
   */
  protected onPhotoSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    /**
     * Updates the preview after the photo has been read.
     * @returns {void}
     */
    reader.onload = (): void => this.photoUrl.set(reader.result as string);
    reader.readAsDataURL(file);
    input.value = '';
  }

  /**
   * Updates the value of one dimension, ignoring negative or invalid numbers.
   * @param {string} key - Key of the edited dimension.
   * @param {Event} event - Input event of the dimension field.
   * @returns {void}
   */
  protected onDimensionInput(key: string, event: Event): void {
    const value = (event.target as HTMLInputElement).valueAsNumber;
    const safeValue = Number.isFinite(value) && value > 0 ? value : 0;
    this.dimensions.update((rows) =>
      rows.map((row) => (row.key === key ? { ...row, value: safeValue } : row)),
    );
  }

  /**
   * Adds a dimension row with the next free key.
   * @returns {void}
   */
  protected addDimension(): void {
    const key = nextDimensionKey(this.dimensions().map((row) => row.key));
    if (key) this.dimensions.update((rows) => [...rows, { key, value: 0 }]);
  }

  /**
   * Removes a dimension row.
   * @param {string} key - Key of the dimension to remove.
   * @returns {void}
   */
  protected removeDimension(key: string): void {
    this.dimensions.update((rows) => rows.filter((row) => row.key !== key));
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
   * Validates the form and emits the new part data.
   * @returns {void}
   */
  protected onSubmit(): void {
    this.submitted.set(true);
    if (!this.name().trim()) return;
    this.save.emit({
      name: this.name().trim(),
      notes: this.notes(),
      material: this.material(),
      photoUrl: this.photoUrl(),
      dimensions: this.dimensions(),
      quantity: this.quantity(),
    });
  }
}
