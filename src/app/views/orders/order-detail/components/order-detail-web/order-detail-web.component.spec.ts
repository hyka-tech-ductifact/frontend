import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import type { OrderPiece } from '../../../../../core/services/order.service';
import { OrderDetailWebComponent, PieceEdit } from './order-detail-web.component';

const PIECE: OrderPiece = {
  id: 'piece-1',
  orderId: 'order-1',
  name: 'Conducto Rectangular',
  description: 'Conducto recto',
  dimensions: 'a: 0.4m, b: 0.3m, L: 2m',
  unitArea: 2.8,
  quantity: 3,
  status: 'pending',
};

describe('OrderDetailWebComponent edit popup', () => {
  let fixture: ComponentFixture<OrderDetailWebComponent>;
  let element: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [OrderDetailWebComponent],
      providers: [provideTranslateService()],
    });
    fixture = TestBed.createComponent(OrderDetailWebComponent);
    fixture.componentRef.setInput('pieces', [PIECE]);
    fixture.componentRef.setInput(
      'calculateUnitArea',
      (piece: OrderPiece, dimensions: { value: number }[]) =>
        (piece.unitArea * dimensions[2].value) / 2,
    );
    fixture.componentRef.setInput('pieceImage', () => 'image.png');
    fixture.detectChanges();
    element = fixture.nativeElement as HTMLElement;
  });

  it('opens pre-filled with the clicked piece, recalculates and emits the edit on save', () => {
    expect(element.querySelector('#edit-modal')).toBeNull();

    element.querySelector<HTMLButtonElement>('.edite-piece-action-btn')!.click();
    fixture.detectChanges();

    expect(element.querySelector('#edit-modal')).not.toBeNull();
    const inputs = element.querySelectorAll<HTMLInputElement>('#edit-modal input');
    expect(inputs[0].value).toBe('3');
    expect(
      Array.from(inputs)
        .slice(1)
        .map((input) => input.value),
    ).toEqual(['0,4', '0,3', '2']);

    inputs[3].value = '1';
    inputs[3].dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(element.querySelector('#edit-modal')!.textContent).toContain('1.40 m²');

    const edits: PieceEdit[] = [];
    fixture.componentInstance.savePiece.subscribe((edit) => edits.push(edit));
    const buttons = element.querySelectorAll<HTMLButtonElement>('#edit-modal button');
    buttons[buttons.length - 2].click();
    fixture.detectChanges();

    expect(edits).toEqual([
      {
        pieceId: 'piece-1',
        changes: { dimensions: 'a: 0.4m, b: 0.3m, L: 1m', unitArea: 1.4, quantity: 3 },
      },
    ]);
    expect(element.querySelector('#edit-modal')).toBeNull();
  });
});
