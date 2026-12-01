import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { CustomDimension, OrderPiecesService } from '../../../core/services/order-pieces.service';
import { OrderPiece, OrderService, PieceChanges } from '../../../core/services/order.service';
import { EditPieceMobileComponent } from './components/edit-piece-mobile/edit-piece-mobile.component';

/**
 * Smart (container) component of the mobile "Edit piece" view.
 * Loads the selected piece from the route, applies the edits through `OrderService`
 * and delegates presentation to `EditPieceMobileComponent`.
 */
@Component({
  selector: 'app-edit-piece',
  imports: [EditPieceMobileComponent],
  templateUrl: './edit-piece.component.html',
  styleUrl: './edit-piece.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditPieceComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly orderService = inject(OrderService);
  private readonly piecesService = inject(OrderPiecesService);

  /** Identifier of the client owning the project, bound from the `:clientId` route segment. */
  public readonly clientId = input<string>();

  /** Identifier of the parent project, bound from the `:projectId` route segment. */
  public readonly projectId = input<string>();

  /** Identifier of the order the piece belongs to, bound from the `:orderId` route segment. */
  public readonly orderId = input<string>();

  /** Identifier of the piece to edit, bound from the `:pieceId` route segment. */
  public readonly pieceId = input<string>();

  /** Pieces of the order. */
  private readonly pieces = signal<OrderPiece[]>([]);

  /** Piece being edited. */
  protected readonly piece = computed(() =>
    this.pieces().find((candidate) => candidate.id === this.pieceId()),
  );

  /** Image shown for the piece: its own photo, its catalog image or a generic diagram. */
  protected readonly imageUrl = computed(() => {
    const piece = this.piece();
    return piece ? this.piecesService.getPieceImage(piece) : '';
  });

  /** Computes the unit area of the piece from edited dimensions. */
  protected readonly unitAreaCalculator = computed(() => {
    const piece = this.piece();
    return (dimensions: CustomDimension[]): number =>
      piece ? this.piecesService.calculatePieceUnitArea(piece, dimensions) : 0;
  });

  /**
   * Loads the pieces of the order for the current route.
   * @returns {void}
   */
  ngOnInit(): void {
    const orderId = this.orderId();
    if (!orderId) return;
    this.orderService
      .getOrderPieces(orderId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((pieces) => this.pieces.set(pieces));

    this.orderService
      .loadOrderPieces(orderId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        /**
         * Logs the failed load; the view keeps what is already in memory.
         * @param {unknown} error - The HTTP error.
         * @returns {void}
         */
        error: (error: unknown) => console.error('Failed to load pieces:', error),
      });
  }

  /**
   * Saves the edited values through `OrderService.updatePiece` and returns to the order detail
   * once the piece is updated.
   * @param {PieceChanges} changes - Edited dimensions, unit area and quantity.
   * @returns {void}
   */
  protected onSave(changes: PieceChanges): void {
    const pieceId = this.pieceId();
    if (!pieceId) return;
    this.orderService.updatePiece(pieceId, changes).subscribe({
      /**
       * Returns to the order detail.
       * @returns {void}
       */
      next: () => this.goBack(),
      /**
       * Logs the failed update; the view stays on the piece.
       * @param {unknown} error - The HTTP error.
       * @returns {void}
       */
      error: (error: unknown) => console.error('Failed to update piece:', error),
    });
  }

  /**
   * Deletes the piece through `OrderService.deletePiece` and returns to the order detail
   * once it is deleted.
   * @returns {void}
   */
  protected onDelete(): void {
    const pieceId = this.pieceId();
    if (!pieceId) return;
    this.orderService.deletePiece(pieceId).subscribe({
      /**
       * Returns to the order detail.
       * @returns {void}
       */
      next: () => this.goBack(),
      /**
       * Logs the failed deletion; the view stays on the piece.
       * @param {unknown} error - The HTTP error.
       * @returns {void}
       */
      error: (error: unknown) => console.error('Failed to delete piece:', error),
    });
  }

  /**
   * Returns to the detail of the order the piece belongs to.
   * @returns {void}
   */
  protected goBack(): void {
    const clientId = this.clientId();
    const projectId = this.projectId();
    const orderId = this.orderId();
    void this.router.navigate(
      clientId && projectId && orderId
        ? ['/client', clientId, 'projects', projectId, 'order-details', orderId]
        : ['/client'],
    );
  }
}
