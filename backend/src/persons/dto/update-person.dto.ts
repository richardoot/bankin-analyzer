import { IsOptional, IsString } from 'class-validator'

export class UpdatePersonDto {
  /** Person name */
  @IsOptional()
  @IsString()
  name?: string
}
