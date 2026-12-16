import type { LoginErrorField } from '@shared/createAccount'

export class FieldError extends Error {
  constructor(
    readonly field: LoginErrorField,
    message: string
  ) {
    super(message)
    this.name = 'FieldError'
  }
}
