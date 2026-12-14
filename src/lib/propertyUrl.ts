export function propertySlug(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return slug || 'home'
}

export function propertyPath(property: { _id: string; title: string }): string {
  return `/properties/${propertySlug(property.title)}/${encodeURIComponent(property._id)}`
}
