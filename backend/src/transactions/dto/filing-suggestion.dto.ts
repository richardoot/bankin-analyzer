import { ApiProperty } from '@nestjs/swagger'

export class FilingSuggestionDto {
  @ApiProperty()
  categoryId!: string

  @ApiProperty({ type: String, nullable: true })
  subcategoryId!: string | null

  @ApiProperty({ description: 'How many similar operations it was read from' })
  matches!: number
}

/** Wrapped: a bare null would be an empty body, not JSON. */
export class FilingSuggestionResponseDto {
  @ApiProperty({ type: FilingSuggestionDto, nullable: true })
  suggestion!: FilingSuggestionDto | null
}
