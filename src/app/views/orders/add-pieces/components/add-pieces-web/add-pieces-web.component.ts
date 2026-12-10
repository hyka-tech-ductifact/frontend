import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { OrderPiece } from '../../../../../core/services/order.service';
import type {
  CatalogPart,
  DimensionChange,
  DimensionValues,
  PieceSortId,
  PieceTypeFilter,
} from '../../../../../core/services/order-pieces.service';
import { PiecesFilterSortComponent } from '../pieces-filter-sort/pieces-filter-sort.component';

/**
 * Web presentation component of the "Add pieces" view, mirroring the
 * `Inventory Management` mockup: header with search, inventory grid and add-part dialog.
 */
@Component({
  selector: 'app-add-pieces-web',
  imports: [TranslatePipe, DecimalPipe, PiecesFilterSortComponent],
  templateUrl: './add-pieces-web.component.html',
  styleUrl: './add-pieces-web.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddPiecesWebComponent {
  /** Catalog parts currently revealed in the grid. */
  readonly parts = input<CatalogPart[]>([]);

  /** Text currently typed in the search box. */
  readonly searchTerm = input('');

  /** Origin filter currently applied. */
  readonly typeFilter = input<PieceTypeFilter>('all');

  /** Whether archived pieces are currently included. */
  readonly includeArchived = input(false);

  /** Sort option currently applied. */
  readonly sortId = input<PieceSortId>('default');

  /** Whether more catalog parts can be revealed. */
  readonly canLoadMore = input(false);

  /** Whether more catalog parts are being loaded. */
  readonly isLoadingMore = input(false);

  /** Part being configured in the dialog, if any. */
  readonly selectedPart = input<CatalogPart | null>(null);

  /** Measurements entered for the selected part. */
  readonly dimensionValues = input<DimensionValues>({});

  /** Quantity entered for the selected part. */
  readonly quantity = input(1);

  /** Area, in m², of one unit of the selected part. */
  readonly unitArea = input(0);

  /** Estimated area, in m², of the selected part for the chosen quantity. */
  readonly estimatedTotalArea = input(0);

  /** Pieces already drafted for the order. */
  readonly addedPieces = input<OrderPiece[]>([]);

  /** Total area, in m², of the drafted pieces. */
  readonly addedTotalArea = input(0);

  /** Emitted when the user clicks the back button. */
  readonly goBack = output<void>();

  /** Emitted when the user wants to create a new custom part. */
  readonly newPart = output<void>();

  /** Emitted with the typed text when the search changes. */
  readonly searchChange = output<string>();

  /** Emitted with the selected origin filter. */
  readonly typeFilterChange = output<PieceTypeFilter>();

  /** Emitted when the user toggles the archived pieces. */
  readonly includeArchivedToggle = output<void>();

  /** Emitted with the selected sort option. */
  readonly sortChange = output<PieceSortId>();

  /** Emitted when the user asks for more catalog parts. */
  readonly loadMore = output<void>();

  /** Emitted with the part id when the user clicks a catalog card. */
  readonly selectPart = output<string>();

  /** Emitted when the dialog is dismissed. */
  readonly closeSelection = output<void>();

  /** Emitted when the user edits a measurement. */
  readonly dimensionChange = output<DimensionChange>();

  /** Emitted with `-1` or `1` when the user clicks a quantity button. */
  readonly quantityChange = output<number>();

  /** Emitted when the user adds the configured part to the order. */
  readonly addToOrder = output<void>();

  /** Emitted with the piece id when the user removes a drafted piece. */
  readonly removePiece = output<string>();

  /** Emitted when the user confirms the drafted pieces. */
  readonly confirm = output<void>();

  /**
   * Forwards the typed search text.
   * @param {Event} event - Input event of the search box.
   * @returns {void}
   */
  protected onSearch(event: Event): void {
    this.searchChange.emit((event.target as HTMLInputElement).value);
  }

  /**
   * Forwards an edited measurement.
   * @param {string} key - Key of the edited dimension.
   * @param {Event} event - Input event of the measurement field.
   * @returns {void}
   */
  protected onDimensionInput(key: string, event: Event): void {
    this.dimensionChange.emit({ key, value: (event.target as HTMLInputElement).valueAsNumber });
  }
}
