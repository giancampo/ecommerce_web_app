/* Data for the E-commerce E-shop */

export const categories = [
    { id: 'new-arrivals', name: 'New Arrivals', title: 'Fresh Looks' },
    { id: 'men', name: 'Men', title: 'Men\'s Collection' },
    { id: 'women', name: 'Women', title: 'Women\'s Collection' },
    { id: 'accessories', name: 'Accessories', title: 'Bags & Jewelry' },
    { id: 'sale', name: 'Sale', title: 'Discounted Items' }
];

// Generate 40 products
const productTypes = ['T-Shirt', 'Jeans', 'Jacket', 'Dress', 'Sneakers', 'Hat', 'Bag', 'Scarf'];
const adjectives = ['Stylish', 'Vintage', 'Modern', 'Classic', 'Urban', 'Cozy', 'Elegant', 'Bold'];

export const products = Array.from({ length: 40 }, (_, i) => {
    const id = (100 + i).toString();
    const type = productTypes[i % productTypes.length];
    const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
    const categoryId = categories[i % 5].id; // Distribute across 5 categories
    const price = Math.floor(Math.random() * 100) + 20;

    return {
        item_id: id,
        item_name: `${adj} ${type}`,
        price: price,
        item_brand: 'FashionStore',
        item_category: categories.find(c => c.id === categoryId).name,
        quantity: 1, // Default processing unit
        image: `https://placehold.co/400x500?text=${encodeURIComponent(adj + ' ' + type)}`,
        description: `This is a great ${adj.toLowerCase()} ${type.toLowerCase()} for your collection. High quality materials and perfect fit.`,
        related_ids: [] // Will be filled dynamically or randomly
    };
});

// Assign related products (random 5 for each)
products.forEach(p => {
    p.related_ids = products
        .filter(xh => xh.item_id !== p.item_id)
        .sort(() => 0.5 - Math.random())
        .slice(0, 5)
        .map(rp => rp.item_id);
});
