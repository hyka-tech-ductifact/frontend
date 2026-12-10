import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular/standalone';
import { EMPTY, catchError, debounce, switchMap, timer } from 'rxjs';
import { DeviceService } from '../../../core/services/device.service';
import { DimensionChange, OrderPiecesService } from '../../../core/services/order-pieces.service';
import { AddPiecesMobileComponent } from './components/add-pieces-mobile/add-pieces-mobile.component';
import { AddPiecesWebComponent } from './components/add-pieces-web/add-pieces-web.component';

/** Delay, in milliseconds, between the last change of the search box and the catalog request. */
const SEARCH_DEBOUNCE_MS = 300;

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
  private readonly destroyRef = inject(DestroyRef);
  private readonly toastController = inject(ToastController);

  /** Service used to determine whether the app is running on a mobile device. */
  protected readonly deviceService = inject(DeviceService);

  /** Catalog search, selection, drafting and calculation state. */
  protected readonly piecesService = inject(OrderPiecesService);

  /** Emits the search, filter and sort selection every time it changes. */
  private readonly catalogQuery$ = toObservable(this.piecesService.catalogQuery);

  /** Identifier of the client owning the project, bound from the `:clientId` route segment. */
  public readonly clientId = input<string>();

  /** Identifier of the parent project, bound from the `:projectId` route segment. */
  public readonly projectId = input<string>();

  /** Identifier of the order receiving the pieces, bound from the `:orderId` route segment. */
  public readonly orderId = input<string>();

  /**
   * Starts a draft for the order (kept when returning from the new part form) and loads the
   * piece definitions the user can pick from. The catalog is reloaded whenever the search,
   * filter or sort changes; typing is debounced and an outdated request is cancelled.
   * @returns {void}
   */
  ngOnInit(): void {
    const orderId = this.orderId();
    if (orderId) this.piecesService.startDraft(orderId);

    let isFirstLoad = true;
    this.catalogQuery$
      .pipe(
        debounce(() => {
          const delay = isFirstLoad ? 0 : SEARCH_DEBOUNCE_MS;
          isFirstLoad = false;
          return timer(delay);
        }),
        switchMap(() =>
          this.piecesService.loadCatalog().pipe(
            catchError((error: unknown) => {
              void this.showError('Could not load the parts catalog.', error);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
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
   * Commits the drafted pieces to the order through the API and returns to its detail
   * once all of them are created.
   * @returns {void}
   */
  protected onConfirm(): void {
    this.piecesService.commitToOrder().subscribe({
      /**
       * Returns to the order detail.
       * @returns {void}
       */
      next: () => this.navigateToOrder(),
      /**
       * Tells the user why the pieces could not be added; the ones not created yet stay drafted.
       * @param {unknown} error - The HTTP error.
       * @returns {void}
       */
      error: (error: unknown) =>
        void this.showError('Could not add the parts to the order.', error),
    });
  }

  /**
   * Shows an error toast, including the message returned by the API when there is one.
   * @param {string} message - Fallback message describing what failed.
   * @param {unknown} error - The HTTP error.
   * @returns {Promise<void>} Resolves once the toast is presented.
   */
  private async showError(message: string, error: unknown): Promise<void> {
    console.error(message, error);
    const apiMessage = (error as { error?: { error?: string } } | null)?.error?.error;
    const toast = await this.toastController.create({
      message: apiMessage ? `${message} ${apiMessage}` : message,
      duration: 4000,
      color: 'danger',
      position: 'top',
    });
    await toast.present();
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
