import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { DeviceService } from '../../../core/services/device.service';
import { NewPartPayload, OrderPiecesService } from '../../../core/services/order-pieces.service';
import { NewPartMobileComponent } from './components/new-part-mobile/new-part-mobile.component';
import { NewPartWebComponent } from './components/new-part-web/new-part-web.component';

/**
 * Smart (container) component of the "New part" form of an order.
 * Reads the route ids, registers the created custom part in `OrderPiecesService`
 * and delegates presentation to the mobile or web sub-component.
 */
@Component({
  selector: 'app-new-part',
  imports: [NewPartMobileComponent, NewPartWebComponent],
  templateUrl: './new-part.component.html',
  styleUrl: './new-part.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewPartComponent {
  private readonly router = inject(Router);
  private readonly piecesService = inject(OrderPiecesService);

  /** Service used to determine whether the app is running on a mobile device. */
  protected readonly deviceService = inject(DeviceService);

  /** Identifier of the client owning the project, bound from the `:clientId` route segment. */
  public readonly clientId = input<string>();

  /** Identifier of the parent project, bound from the `:projectId` route segment. */
  public readonly projectId = input<string>();

  /** Identifier of the order receiving the part, bound from the `:orderId` route segment. */
  public readonly orderId = input<string>();

  /**
   * Creates the custom part through the API, drafts it for the order and returns to the
   * pieces view once it is created.
   * @param {NewPartPayload} payload - Data collected by the form.
   * @returns {void}
   */
  protected onSave(payload: NewPartPayload): void {
    const orderId = this.orderId();
    if (!orderId) return;
    this.piecesService.startDraft(orderId);
    this.piecesService.addCustomPart(orderId, payload).subscribe({
      /**
       * Returns to the "Add pieces" view.
       * @returns {void}
       */
      next: () => this.goBack(),
      /**
       * Logs the failed creation; the view stays on the form.
       * @param {unknown} error - The HTTP error.
       * @returns {void}
       */
      error: (error: unknown) => console.error('Failed to create part:', error),
    });
  }

  /**
   * Returns to the "Add pieces" view of the order.
   * @returns {void}
   */
  protected goBack(): void {
    const clientId = this.clientId();
    const projectId = this.projectId();
    const orderId = this.orderId();
    void this.router.navigate(
      clientId && projectId && orderId
        ? ['/client', clientId, 'projects', projectId, 'order-details', orderId, 'add-pieces']
        : ['/client'],
    );
  }
}
