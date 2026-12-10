import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ClientsService } from '../../../core/services/clients.service';
import { DeviceService } from '../../../core/services/device.service';
import { ClientMobileComponent } from './components/client-mobile/client-mobile.component';
import { ClientWebComponent } from './components/client-web/client-web.component';

/**
 * Smart (container) component for the clients main page.
 * Delegates presentation to platform-specific sub-components and coordinates
 * client management operations through `ClientsService`.
 */
@Component({
  selector: 'app-client-main',
  imports: [ClientMobileComponent, ClientWebComponent],
  templateUrl: './client-main.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientMainComponent implements OnInit {
  protected readonly router = inject(Router);
  protected readonly authService = inject(AuthService);

  /** Service used to determine whether the app is running on a mobile device. */
  protected readonly deviceService = inject(DeviceService);

  /** Service that provides and manages the list of clients. */
  protected readonly clientsService = inject(ClientsService);

  /** Loads the first page of clients for the current dashboard view. */
  ngOnInit(): void {
    void this.clientsService.getClients().subscribe();
  }

  /**
   * Handles the delete-client event emitted by a child component.
   * `ClientsService.deleteClient` removes the client from its state on success.
   * @param {string} id - The unique identifier of the client to delete.
   * @returns {void}
   */
  onDeleteClient(id: string): void {
    this.clientsService.deleteClient(id).subscribe({
      /**
       * Logs the failed deletion; the client list is left untouched.
       * @param {unknown} error - The HTTP error.
       */
      error: (error: unknown) => {
        console.error('Failed to delete client:', error);
      },
    });
  }

  /**
   * Handles the add-client event emitted by a child component.
   * Intended to open an add-client modal or navigation form.
   * @returns {void}
   */
  onAddClient(): void {
    void this.router.navigate(['/client/new']);
  }

  /**
   * Handles the edit-client event emitted by a child component.
   * @param {string} id - The unique identifier of the client to edit.
   * @returns {void}
   */
  onEditClient(id: string): void {
    void this.router.navigate(['/client', id, 'edit']);
  }

  /**
   * Handles the view-details event emitted by a child component.
   * Navigates to the selected client's projects page.
   * @param {string} id - The unique identifier of the client to view.
   * @returns {void}
   */
  onViewDetails(id: string): void {
    void this.router.navigate(['/client', id, 'projects']);
  }
}
