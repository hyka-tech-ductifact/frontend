import { ChangeDetectionStrategy, Component, OnInit, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { DeviceService } from '../../../core/services/device.service';
import { DimensionChange, OrderPiecesService } from '../../../core/services/order-pieces.service';
import { AddPiecesMobileComponent } from './components/add-pieces-mobile/add-pieces-mobile.component';
import { AddPiecesWebComponent } from './components/add-pieces-web/add-pieces-web.component';

/**
 * Smart (container) component of the "Add pieces" view of an order.
 * Reads the route ids, drives `OrderPiecesService` and delegates presentation
 * to the mobile or web sub-component.
 */
@Component({
  selector: 'app-add-pieces',
  imports: [AddPiecesMobileComponent, AddPiecesWebComponent],
  templateUrl: './add-pieces.component.html',
  styleUrl: './add-pieces.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddPiecesComponent implements OnInit {
  private readonly router = inject(Router);

  /** Service used to determine whether the app is running on a mobile device. */
  protected readonly deviceService = inject(DeviceService);

  /** Catalog search, selection, drafting and calculation state. */
  protected readonly piecesService = inject(OrderPiecesService);

  /** Identifier of the client owning the project, bound from the `:clientId` route segment. */
  public readonly clientId = input<string>();

  /** Identifier of the parent project, bound from the `:projectId` route segment. */
  public readonly projectId = input<string>();

  /** Identifier of the order receiving the pieces, bound from the `:orderId` route segment. */
  public readonly orderId = input<string>();

  /**
   * Starts a draft for the order, keeping it when returning from the new part form.
   * @returns {void}
   */
  ngOnInit(): void {
    const orderId = this.orderId();
    if (orderId) this.piecesService.startDraft(orderId);
  }

  /**
   * Opens the form to create a new custom part for the order.
   * @returns {void}
   */
  protected onNewPart(): void {
    this.navigateTo('new-part');
  }

  /**
   * Discards the drafted pieces and returns to the order detail.
   * @returns {void}
   */
  protected goBack(): void {
    this.piecesService.reset();
    this.navigateToOrder();
  }

  /**
   * Adds the configured part to the drafted pieces of the order.
   * @returns {void}
   */
  protected onAddToOrder(): void {
    const orderId = this.orderId();
    if (!orderId) return;
    this.piecesService.addPiece(orderId);
  }

  /**
   * Updates one measurement of the selected part.
   * @param {DimensionChange} change - Edited dimension key and value.
   * @returns {void}
   */
  protected onDimensionChange(change: DimensionChange): void {
    this.piecesService.setDimension(change.key, change.value);
  }

  /**
   * Commits the drafted pieces to the order and returns to its detail.
   * @returns {void}
   */
  protected onConfirm(): void {
    this.piecesService.commitToOrder();
    this.navigateToOrder();
  }

  /**
   * Navigates to a sub-route of the order (e.g. `new-part`).
   * @param {string} segment - Route segment appended to the order detail path.
   * @returns {void}
   */
  private navigateTo(segment: string): void {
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
      segment,
    ]);
  }

  /**
   * Navigates to the detail of the order the pieces are added to.
   * @returns {void}
   */
  private navigateToOrder(): void {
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
