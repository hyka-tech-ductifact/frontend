import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { of, switchMap } from 'rxjs';
import { DeviceService } from '../../../core/services/device.service';
import { CustomDimension, OrderPiecesService } from '../../../core/services/order-pieces.service';
import { Order, OrderPiece, OrderService } from '../../../core/services/order.service';
import { OrderDetailMobileComponent } from './components/order-detail-mobile/order-detail-mobile.component';
import {
  OrderDetailWebComponent,
  PieceEdit,
} from './components/order-detail-web/order-detail-web.component';

/**
 * Smart (container) component for the detail of a single order.
 * Reads `clientId`/`projectId`/`orderId` from the route, loads the order and its
 * pieces from `OrderService` and delegates presentation to the mobile or web sub-component.
 */
@Component({
  selector: 'app-order-detail',
  imports: [OrderDetailMobileComponent, OrderDetailWebComponent],
  templateUrl: './order-detail.component.html',
  styleUrl: './order-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderDetailComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly orderService = inject(OrderService);
  private readonly piecesService = inject(OrderPiecesService);

  /** Service used to determine whether the app is running on a mobile device. */
  protected readonly deviceService = inject(DeviceService);

  /** Identifier of the client owning the project, bound from the `:clientId` route segment. */
  public readonly clientId = input<string>();

  /** Identifier of the parent project, bound from the `:projectId` route segment. */
  public readonly projectId = input<string>();

  /** Identifier of the order to display, bound from the `:orderId` route segment. */
  public readonly orderId = input<string>();

  /** Order displayed in the detail view. */
  protected readonly order = signal<Order | undefined>(undefined);

  /** Pieces that belong to the displayed order. */
  protected readonly pieces = signal<OrderPiece[]>([]);

  /**
   * Computes the unit area of a piece from its edited dimensions.
   * @param {OrderPiece} piece - Piece being edited.
   * @param {CustomDimension[]} dimensions - Edited dimensions.
   * @returns {number} The unit area in square meters.
   */
  protected readonly calculateUnitArea = (
    piece: OrderPiece,
    dimensions: CustomDimension[],
  ): number => this.piecesService.calculatePieceUnitArea(piece, dimensions);

  /**
   * Resolves the image shown for a piece in the edit popup.
   * @param {OrderPiece} piece - Piece whose image is displayed.
   * @returns {string} The image URL.
   */
  protected readonly pieceImage = (piece: OrderPiece): string =>
    this.piecesService.getPieceImage(piece);

  /**
   * Loads the order and its pieces for the current route.
   * @returns {void}
   */
  ngOnInit(): void {
    const orderId = this.orderId();
    if (!orderId) return;

    this.orderService
      .getOrderById(orderId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((order) => this.order.set(order));

    this.orderService
      .getOrderPieces(orderId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((pieces) => this.pieces.set(pieces));

    // The order is resolved from its project's list, so load it when opened directly by URL.
    const projectId = this.projectId();
    const orders$ = projectId
      ? this.orderService.loadOrdersByProjectId(projectId)
      : of<Order[]>([]);
    orders$
      .pipe(
        switchMap(() => this.orderService.loadOrderPieces(orderId)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        /**
         * Logs the failed load; the view keeps what is already in memory.
         * @param {unknown} error - The HTTP error.
         * @returns {void}
         */
        error: (error: unknown) => console.error('Failed to load order detail:', error),
      });
  }

  /**
   * Navigates back to the orders list of the project.
   * @returns {void}
   */
  protected goBack(): void {
    const clientId = this.clientId();
    const projectId = this.projectId();
    void this.router.navigate(
      clientId && projectId ? ['/client', clientId, 'projects', projectId, 'orders'] : ['/client'],
    );
  }

  /**
   * Opens the view to add pieces to the displayed order.
   * @returns {void}
   */
  protected onAddPiece(): void {
    const clientId = this.clientId();
    const projectId = this.projectId();
    const orderId = this.orderId();
    if (!clientId || !projectId || !orderId) return;
    void this.router.navigate([
      '/client',
      clientId,
      'projects',
      projectId,
      'order-details',
      orderId,
      'add-pieces',
    ]);
  }

  /**
   * Opens the view to edit the dimensions and quantity of a piece.
   * @param {string} pieceId - Unique identifier of the piece to edit.
   * @returns {void}
   */
  protected onEditPiece(pieceId: string): void {
    const clientId = this.clientId();
    const projectId = this.projectId();
    const orderId = this.orderId();
    if (!clientId || !projectId || !orderId) return;
    void this.router.navigate([
      '/client',
      clientId,
      'projects',
      projectId,
      'order-details',
      orderId,
      'pieces',
      pieceId,
      'edit',
    ]);
  }

  /**
   * Marks the displayed order as completed through `OrderService.updateOrderStatus`.
   * @returns {void}
   */
  protected onMarkAsOrdered(): void {
    const order = this.order();
    if (!order) return;
    this.orderService.updateOrderStatus(order.id, 'completed').subscribe({
      /**
       * Logs the failed update; the order keeps its current status.
       * @param {unknown} error - The HTTP error.
       * @returns {void}
       */
      error: (error: unknown) => console.error('Failed to update order status:', error),
    });
  }

  /**
   * Deletes the displayed order and returns to the project's orders list once it is deleted.
   * @returns {void}
   */
  protected onDeleteOrder(): void {
    const order = this.order();
    if (!order) return;
    this.orderService.deleteOrder(order.id).subscribe({
      /**
       * Returns to the project's orders list.
       * @returns {void}
       */
      next: () => this.goBack(),
      /**
       * Logs the failed deletion; the view stays on the order.
       * @param {unknown} error - The HTTP error.
       * @returns {void}
       */
      error: (error: unknown) => console.error('Failed to delete order:', error),
    });
  }

  /**
   * Saves the edited dimensions and quantity of a piece.
   * @param {PieceEdit} edit - Piece id and its edited values.
   * @returns {void}
   */
  protected onSavePiece(edit: PieceEdit): void {
    this.orderService.updatePiece(edit.pieceId, edit.changes).subscribe({
      /**
       * Logs the failed update; the piece keeps its current values.
       * @param {unknown} error - The HTTP error.
       * @returns {void}
       */
      error: (error: unknown) => console.error('Failed to update piece:', error),
    });
  }

  /**
   * Deletes a piece from the displayed order.
   * @param {string} pieceId - Unique identifier of the piece to delete.
   * @returns {void}
   */
  protected onDeletePiece(pieceId: string): void {
    this.orderService.deletePiece(pieceId).subscribe({
      /**
       * Logs the failed deletion; the piece list is left untouched.
       * @param {unknown} error - The HTTP error.
       * @returns {void}
       */
      error: (error: unknown) => console.error('Failed to delete piece:', error),
    });
  }
}
