import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

// Small helper used across the React UI to combine conditional class names.
// `clsx` handles truthy/falsy values and arrays, while `twMerge` removes
// conflicting Tailwind classes so the final class string stays predictable.
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
