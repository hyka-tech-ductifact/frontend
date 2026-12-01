/** Client as returned by `ClientResponse` in the API. */
export interface Client {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  // TODO(api): `address` and `type` are not part of `ClientResponse`; confirm with backend before reading them.
  address?: string;
  type?: string;
  description?: string;
  user_id: string;
  // TODO(api): `created_at`/`updated_at` are not part of `ClientResponse`; confirm with backend before reading them.
  created_at?: string;
  updated_at?: string;
}

export interface PaginatedClientsResponse {
  data: Client[];
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
}

/** Payload of `POST /clients` (`CreateClientRequest`). */
export interface CreateClientDto {
  name: string;
  phone: string;
  email?: string;
  description?: string;
  // TODO(api): `address` and `type` are not part of `CreateClientRequest`; do not send until confirmed.
  // address?: string;
  // type?: string;
}

export type UpdateClientDto = Partial<CreateClientDto>;
