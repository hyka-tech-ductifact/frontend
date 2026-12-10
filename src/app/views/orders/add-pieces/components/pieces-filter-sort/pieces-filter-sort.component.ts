import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  input,
  output,
  signal,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
  PIECE_SORT_OPTIONS,
  PIECE_TYPE_FILTER_OPTIONS,
  type PieceSortId,
  type PieceTypeFilter,
} from '../../../../../core/services/order-pieces.service';

/** Menu of the toolbar that is currently open. */
type OpenMenu = 'filter' | 'sort' | null;

/**
 * "Filter" and "Sort" buttons of the "Add pieces" view with their dropdown menus. Shared by the
 * web and mobile layouts; the menus offer the options supported by `listPieceDefinitions`.
 */
@Component({
  selector: 'app-pieces-filter-sort',
  imports: [TranslatePipe],
  templateUrl: './pieces-filter-sort.component.html',
  styleUrl: './pieces-filter-sort.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PiecesFilterSortComponent {
  /** Origin filter currently applied. */
  readonly typeFilter = input<PieceTypeFilter>('all');

  /** Whether archived pieces are currently included. */
  readonly includeArchived = input(false);

  /** Sort option currently applied. */
  readonly sortId = input<PieceSortId>('default');

  /** Mobile layout: panels span from the toolbar row instead of hanging from each button. */
  readonly compact = input(false);

  /** Emitted with the selected origin filter. */
  readonly typeFilterChange = output<PieceTypeFilter>();

  /** Emitted when the user toggles the archived pieces. */
  readonly includeArchivedToggle = output<void>();

  /** Emitted with the selected sort option. */
  readonly sortChange = output<PieceSortId>();

  protected readonly typeFilterOptions = PIECE_TYPE_FILTER_OPTIONS;
  protected readonly sortOptions = PIECE_SORT_OPTIONS;

  /** Menu currently open, if any. */
  protected readonly openMenu = signal<OpenMenu>(null);

  /**
   * Opens a menu, or closes it when it is already open.
   * @param {'filter' | 'sort'} menu - Menu to toggle.
   * @returns {void}
   */
  protected toggleMenu(menu: 'filter' | 'sort'): void {
    this.openMenu.update((current) => (current === menu ? null : menu));
  }

  /**
   * Closes the open menu.
   * @returns {void}
   */
  @HostListener('document:keydown.escape')
  protected closeMenu(): void {
    this.openMenu.set(null);
  }

  /**
   * Applies an origin filter and closes the menu.
   * @param {PieceTypeFilter} type - Selected filter.
   * @returns {void}
   */
  protected selectType(type: PieceTypeFilter): void {
    this.typeFilterChange.emit(type);
    this.closeMenu();
  }

  /**
   * Toggles the archived pieces and closes the menu.
   * @returns {void}
   */
  protected toggleArchived(): void {
    this.includeArchivedToggle.emit();
    this.closeMenu();
  }

  /**
   * Applies a sort option and closes the menu.
   * @param {PieceSortId} sort - Selected sort option.
   * @returns {void}
   */
  protected selectSort(sort: PieceSortId): void {
    this.sortChange.emit(sort);
    this.closeMenu();
  }
}
