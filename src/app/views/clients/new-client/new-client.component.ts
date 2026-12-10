import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular/standalone';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import type { CreateClientDto, UpdateClientDto } from '../../../core/models/client.model';
import { ClientsService } from '../../../core/services/clients.service';
import { DeviceService } from '../../../core/services/device.service';
import { NewClientMobileComponent } from './components/new-client-mobile/new-client-mobile.component';
import { NewClientWebComponent } from './components/new-client-web/new-client-web.component';

/**
 * Smart (container) component for the new-client page.
 * Delegates presentation to platform-specific sub-components and coordinates
 * client creation through `ClientsService`.
 */
@Component({
  selector: 'app-new-client',
  imports: [NewClientMobileComponent, NewClientWebComponent],
  templateUrl: './new-client.component.html',
  styleUrl: './new-client.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewClientComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly clientsService = inject(ClientsService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toastController = inject(ToastController);
  private readonly translateService = inject(TranslateService);

  /** Service used to determine whether the app is running on a mobile device. */
  protected readonly deviceService = inject(DeviceService);

  /** Signal reflecting whether a create-client request is in progress. */
  readonly isSubmitting = signal(false);

  /** Whether the form is updating an existing client. */
  readonly isEditMode = signal(false);

  private clientId = '';

  /** Reactive form group backing the new-client fields. */
  readonly clientForm = this.fb.group({
    name: ['', [Validators.required]],
    phone: ['', [Validators.required]],
    email: [''],
    description: [''],
  });

  /**
   * Initializes the component and loads the client when editing.
   * @returns {void}
   */
  ngOnInit(): void {
    this.clientId = this.route.snapshot.paramMap.get('clientId') ?? '';
    this.isEditMode.set(Boolean(this.clientId));

    if (this.isEditMode()) {
      void this.loadClient();
    }
  }

  /**
   * Loads the existing client and patches the form values.
   * @returns {Promise<void>}
   */
  private async loadClient(): Promise<void> {
    const client = await firstValueFrom(this.clientsService.getClientById(this.clientId));
    if (!client) {
      await this.showToast('CLIENTS.NEW_CLIENT.FEEDBACK.LOAD_ERROR', 'danger');
      this.navigateToClientList();
      return;
    }

    this.clientForm.patchValue({
      name: client.name ?? '',
      phone: client.phone ?? '',
      email: client.email ?? '',
      description: client.description ?? '',
    });
  }

  /**
   * Validates and submits the new-client form, creating the client through the API.
   * Navigates back to the client list on success.
   * @returns {void}
   */
  async onSubmit(): Promise<void> {
    if (this.clientForm.invalid || this.isSubmitting()) {
      this.clientForm.markAllAsTouched();
      return;
    }

    this.isSubmitting.set(true);
    const payload = this.clientForm.getRawValue() as CreateClientDto;

    try {
      if (this.isEditMode()) {
        await firstValueFrom(
          this.clientsService.updateClient(this.clientId, payload as UpdateClientDto),
        );
        await this.showToast('CLIENTS.NEW_CLIENT.FEEDBACK.UPDATE_SUCCESS', 'success');
      } else {
        await firstValueFrom(this.clientsService.createClient(payload));
        await this.showToast('CLIENTS.NEW_CLIENT.FEEDBACK.CREATE_SUCCESS', 'success');
      }
      this.isSubmitting.set(false);
      this.navigateToClientList();
    } catch (error) {
      this.isSubmitting.set(false);
      console.error(
        this.isEditMode() ? 'Failed to update client:' : 'Failed to create client:',
        error,
      );
      await this.showToast(
        this.isEditMode()
          ? 'CLIENTS.NEW_CLIENT.FEEDBACK.UPDATE_ERROR'
          : 'CLIENTS.NEW_CLIENT.FEEDBACK.CREATE_ERROR',
        'danger',
      );
    }
  }

  /**
   * Cancels client creation and returns to the client list without saving.
   * @returns {void}
   */
  onCancel(): void {
    this.navigateToClientList();
  }

  /**
   * Navigates back to the client dashboard.
   * @returns {void}
   */
  private navigateToClientList(): void {
    void this.router.navigate(['/client']);
  }

  /**
   * Displays a translated toast notification.
   * @param {string} messageKey - Translation key for the toast message.
   * @param {'danger' | 'success'} color - Toast severity color.
   * @returns {Promise<void>}
   */
  private async showToast(messageKey: string, color: 'danger' | 'success'): Promise<void> {
    const toast = await this.toastController.create({
      message: this.translateService.instant(messageKey),
      duration: 3000,
      color,
      position: 'bottom',
    });
    await toast.present();
  }
}
