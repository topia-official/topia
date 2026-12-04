interface FunctionHelp {
  name: string
  signature: string
  description: string
  min: number
  max?: number
}

function help(name: string, parameters: string, description: string, min: number, max?: number): FunctionHelp {
  return { name, signature: name + '(' + parameters + ')', description, min, max }
}

export const FORMULA_FUNCTIONS: readonly FunctionHelp[] = [
  help('prop', '"name"', 'Read a database property by name or ID.', 1, 1),
  help('id', 'page', 'Read a related page ID, or omit the page for the current record.', 0, 1),
  help('if', 'condition, whenTrue, whenFalse', 'Choose between two values.', 3, 3),
  help('ifs', 'condition, value, …, fallback', 'Return the value for the first true condition.', 2),
  help('let', 'name, value, expression', 'Give a value a local name for use in the expression.', 3, 3),
  help('lets', 'name, value, …, expression', 'Bind several local names in order and evaluate the final expression.', 3),
  help('empty', 'value', 'Check whether a value is empty.', 1, 1),
  help('not', 'condition', 'Reverse a condition.', 1, 1),
  help('and', 'condition, …', 'Check whether all conditions are true.', 1),
  help('or', 'condition, …', 'Check whether any condition is true.', 1),
  help('round', 'number', 'Round to the nearest integer.', 1, 1),
  help('floor', 'number', 'Round down to an integer.', 1, 1),
  help('ceil', 'number', 'Round up to an integer.', 1, 1),
  help('abs', 'number', 'Return a number without its sign.', 1, 1),
  help('toNumber', 'value', 'Convert a value to a number.', 1, 1),
  help('min', 'number, …', 'Find the smallest number.', 1),
  help('max', 'number, …', 'Find the largest number.', 1),
  help('sum', 'number, …', 'Add numbers or the values in a list.', 1),
  help('mean', 'number, …', 'Calculate the average.', 1),
  help('concat', 'value, …', 'Join lists into one list or combine values as text.', 1),
  help('format', 'value', 'Convert a value to text.', 1, 1),
  help('lower', 'text', 'Convert text to lowercase.', 1, 1),
  help('upper', 'text', 'Convert text to uppercase.', 1, 1),
  help('length', 'text or list', 'Count characters or list items.', 1, 1),
  help('contains', 'text or list, value', 'Check whether a value appears inside text or a list.', 2, 2),
  help('replace', 'text, find, replacement', 'Replace the first matching text.', 3, 3),
  help('repeat', 'text, count', 'Repeat the text count times.', 2, 2),
  help('join', 'list, separator', 'Join list items with a separator.', 1, 2),
  help('first', 'list', 'Return the first item.', 1, 1),
  help('last', 'list', 'Return the last item.', 1, 1),
  help('unique', 'list', 'Return each list value once.', 1, 1),
  help('includes', 'list, value', 'Check whether a list includes a value.', 2, 2),
  help('map', 'list, expression', 'Transform each item using current and its zero-based index.', 2, 2),
  help('filter', 'list, condition', 'Keep each item for which the condition is true.', 2, 2),
  help('find', 'list, condition', 'Return the first item that satisfies the condition.', 2, 2),
  help('findIndex', 'list, condition', 'Return the zero-based index of the first match, or -1.', 2, 2),
  help('some', 'list, condition', 'Check if at least one item satisfies the condition.', 2, 2),
  help('every', 'list, condition', 'Check if all items satisfy the condition.', 2, 2),
  help('at', 'list, index', 'Return the item at the specified zero-based index.', 2, 2),
  help('slice', 'list, start, end', 'Extract part of a list, excluding the optional end position.', 2, 3),
  help('flat', 'list', 'Combine a list of lists into one list.', 1, 1),
  help('reverse', 'list', 'Return the items in reverse order.', 1, 1),
  help('split', 'text, separator', 'Split text into a list.', 2, 2),
  help('now', '', 'Return the local date and time.', 0, 0),
  help('today', '', 'Return the current date.', 0, 0),
  help('parseDate', '"iso date"', 'Read an ISO date or date and time.', 1, 1),
  help('dateStart', 'date', 'Return the start of a date range.', 1, 1),
  help('dateEnd', 'date', 'Return the end of a date range.', 1, 1),
  help('dateRange', 'start, end', 'Combine two dates into a range.', 2, 2),
  help('timestamp', 'date', 'Read a date as milliseconds since the Unix epoch.', 1, 1),
  help('fromTimestamp', 'milliseconds', 'Convert a Unix timestamp to a date and time.', 1, 1),
  help('dateBetween', 'first, second, "days"', 'Count whole units from minutes to years between two dates.', 2, 3),
  help('dateAdd', 'date, amount, "days"', 'Move a date forward by the specified units.', 2, 3),
  help('dateSubtract', 'date, amount, "days"', 'Move a date backward by the specified units.', 2, 3)
]
