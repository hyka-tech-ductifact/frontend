import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';
import { DeviceService } from '../../core/services/device.service';
import { OrderPiecesService } from '../../core/services/order-pieces.service';
import { OrderService, type OrderPiece } from '../../core/services/order.service';
import { EditPieceComponent } from './edit-piece/edit-piece.component';
import { NewPartComponent } from './new-part/new-part.component';

describe('Order form cancellation', () => {
  const navigate = jest.fn().mockResolvedValue(true);
  const isMobile = signal(true);
  const piece: OrderPiece = {
    id: 'piece',
    orderId: 'order',
    name: 'Piece',
    description: '',
    dimensions: 'a: 1m',
    unitArea: 1,
    quantity: 1,
    status: 'pending',
  };

  beforeEach(() => {
    navigate.mockClear();
    TestBed.configureTestingModule({
      imports: [EditPieceComponent, NewPartComponent],
      providers: [
        provideTranslateService(),
        { provide: Router, useValue: { navigate } },
        { provide: DeviceService, useValue: { isMobile } },
        {
          provide: OrderPiecesService,
          useValue: {
            /**
             * Returns a placeholder image for the piece.
             * @returns {string} The image URL.
             */
            getPieceImage: (): string => 'image.png',
            /**
             * Returns an area for the piece being edited.
             * @returns {number} The area in square meters.
             */
            calculatePieceUnitArea: (): number => 1,
          },
        },
        {
          provide: OrderService,
          useValue: {
            /**
             * Returns the current pieces.
             * @returns {Observable<OrderPiece[]>} The piece list.
             */
            getOrderPieces: (): Observable<OrderPiece[]> => of([piece]),
            /**
             * Loads the pieces.
             * @returns {Observable<OrderPiece[]>} The piece list.
             */
            loadOrderPieces: (): Observable<OrderPiece[]> => of([piece]),
          },
        },
      ],
    });
  });

  it.each([true, false])('returns from the new part form (mobile: %s)', (mobile) => {
    isMobile.set(mobile);
    const fixture = TestBed.createComponent(NewPartComponent);
    fixture.componentRef.setInput('clientId', 'client');
    fixture.componentRef.setInput('projectId', 'project');
    fixture.componentRef.setInput('orderId', 'order');
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('button')!.click();
    element.querySelector<HTMLButtonElement>('.cancel-btn')!.click();

    expect(navigate).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledWith([
      '/client',
      'client',
      'projects',
      'project',
      'order-details',
      'order',
      'add-pieces',
    ]);
  });

  it('returns from the mobile edit piece form', () => {
    const fixture = TestBed.createComponent(EditPieceComponent);
    fixture.componentRef.setInput('clientId', 'client');
    fixture.componentRef.setInput('projectId', 'project');
    fixture.componentRef.setInput('orderId', 'order');
    fixture.componentRef.setInput('pieceId', 'piece');
    fixture.detectChanges();

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button')!.click();

    expect(navigate).toHaveBeenCalledWith([
      '/client',
      'client',
      'projects',
      'project',
      'order-details',
      'order',
    ]);
  });
});
