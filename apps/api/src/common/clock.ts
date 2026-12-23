import { Injectable } from '@nestjs/common';

/** The current time. Tests replace it to check cutoffs and price changes. */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}
