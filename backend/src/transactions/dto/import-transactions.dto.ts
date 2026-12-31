import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsArray, IsOptional, IsString, ValidateNested } from 'class-validator'
import { CreateTransactionDto } from './create-transaction.dto'

export class ImportAccountChoiceDto {
  /** A `Compte` label the export uses */
  @IsString()
  label!: string

  /** The existing account the user says it is */
  @IsString()
  accountId!: string
}

export class ImportTransactionsDto {
  @ApiProperty({
    type: [CreateTransactionDto],
    description: 'Transactions to import',
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateTransactionDto)
  transactions!: CreateTransactionDto[]

  /** Import history ID to link transactions to */
  @IsOptional()
  @IsString()
  importHistoryId?: string

  @ApiProperty({
    type: [ImportAccountChoiceDto],
    required: false,
    description:
      'Which existing account an unknown label is. A label left out, and ' +
      'known to nobody, gets an account of its own.',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportAccountChoiceDto)
  accountChoices?: ImportAccountChoiceDto[]
}

export class ImportResultDto {
  /** Number of new transactions imported */
  imported!: number

  /** Number of duplicate transactions ignored */
  duplicates!: number

  /** Total transactions sent */
  total!: number
}
