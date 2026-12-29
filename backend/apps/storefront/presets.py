from apps.storefront.models import StorefrontSection, StorefrontConfig

def get_base_sections(business_type: str) -> list:
    """Returns a tailored list of sections based on business type."""
    
    # Generic footer for all
    footer = {
        "type": StorefrontSection.SectionType.FOOTER,
        "order": 9, "enabled": True,
        "settings": {
            "tagline": "Quality products, delivered to your door.",
            "links": [{"label": "Home", "url": "/"}, {"label": "Shop", "url": "/shop"}, {"label": "About", "url": "/about"}],
        },
    }

    if business_type == "fashion":
        # A fashion house is a campaign, not a catalogue. The runway layout
        # leads with a full-bleed lookbook, product rails, edit tiles and a
        # dark closing footer; the section copy below follows that rhythm.
        return [
            {
                "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
                "order": 1, "enabled": True,
                "settings": {
                    "text": "HELLO, DECEMBER! STEP INTO THE SEASON WITH EFFORTLESS STYLE. DISCOVER THE COLLECTION.",
                    "bg_color": "#5b2333", "text_color": "#f4ede8",
                },
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "It begins with a line.",
                    "subtitle": "A thread pulled from heritage, a rhythm drawn from Aṣọ-Òké — cloth cut with intention for the woman who moves through the world on her own terms.",
                    "button_text": "SHOP THE NEW ARRIVALS",
                    "button_url": "/shop",
                    "image": "https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 3, "enabled": True,
                "settings": {"title": "Shop the new arrivals"},
            },
            {
                "type": StorefrontSection.SectionType.CATEGORIES,
                "order": 4, "enabled": True,
                "settings": {"title": "Find the perfect piece", "show_all": True},
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 5, "enabled": True,
                "settings": {
                    "title": "Our philosophy",
                    "content": "We blend the sculptural with the soulful, drawing on heritage textiles and modern silhouettes to make pieces that feel like a second skin. Each collection is cut in small runs, finished by hand and made to be worn for years, not a season. Every piece carries the hand of the maker and the ease of the woman who wears it.",
                    "image": "https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&q=80&w=900",
                },
            },
            {
                "type": StorefrontSection.SectionType.PROMO_BANNER,
                "order": 6, "enabled": True,
                "settings": {
                    "title": "The Lovers Edit",
                    "subtitle": "Considered pieces for slow mornings and long evenings. Limited runs, made to be kept.",
                    "button_text": "EXPLORE THE EDIT",
                    "button_url": "/shop",
                    "image": "https://images.unsplash.com/photo-1496747611176-843222e1e57c?auto=format&fit=crop&q=80&w=1600",
                },
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 7, "enabled": True,
                "settings": {"title": "The full collection", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.NEWSLETTER,
                "order": 8, "enabled": True,
                "settings": {
                    "title": "Sign up for our newsletter",
                    "subtitle": "First access to new arrivals, private edits and studio stories — straight to your inbox.",
                    "placeholder": "Email address",
                    "button_text": "Subscribe",
                },
            },
            {
                "type": StorefrontSection.SectionType.FOOTER,
                "order": 9, "enabled": True,
                "settings": {
                    "tagline": "Sculptural silhouettes and heritage cloth, cut with intention.",
                    "links": [
                        {"label": "Contact Us", "url": "#contact"},
                        {"label": "Shipping", "url": "/shop"},
                        {"label": "Terms of Service", "url": "/shop"},
                        {"label": "Refund and Return policy", "url": "/shop"},
                        {"label": "About Us", "url": "#about"},
                        {"label": "Size Chart", "url": "/shop"},
                    ],
                },
            },
        ]

    elif business_type == "beauty":
        return [
            {
                "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
                "order": 1, "enabled": True,
                "settings": {"text": "Cruelty-free & organic beauty products.", "bg_color": "#f472b6", "text_color": "#ffffff"},
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "Glow From Within",
                    "subtitle": "Premium skincare and cosmetics that enhance your natural beauty.",
                    "button_text": "Discover Your Routine",
                    "image": "https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 3, "enabled": True,
                "settings": {
                    "title": "Our Philosophy",
                    "content": "We believe in clean, sustainable beauty. Every product is carefully formulated to nourish your skin and protect the environment.",
                    "image": "https://images.unsplash.com/photo-1556228578-0d85b1a4d571?auto=format&fit=crop&q=80&w=800",
                },
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 4, "enabled": True,
                "settings": {"title": "Must-Haves"},
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 5, "enabled": True,
                "settings": {"title": "Full Collection", "show_sidebar": False},
            },
            footer
        ]

    elif business_type == "wigs":
        # A wig boutique sells a look and a fit, not a generic beauty SKU.
        # The wigs layout reads as a salon lookbook: portrait cards, texture-led
        # categories and space for a fitting/consultation message.
        return [
            {
                "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
                "order": 1, "enabled": True,
                "settings": {
                    "text": "Complimentary lace customisation on every unit · Free styling consult",
                    "bg_color": "#6b3f2a", "text_color": "#ffffff",
                },
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "Luxury hair, made to feel like yours",
                    "subtitle": "Premium human-hair wigs, bundles and custom units — styled, fitted and delivered across Cameroon.",
                    "button_text": "Shop the collection",
                    "image": "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.CATEGORIES,
                "order": 3, "enabled": True,
                "settings": {"title": "Shop by texture & length", "show_all": True},
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 4, "enabled": True,
                "settings": {"title": "Best-selling units"},
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 5, "enabled": True,
                "settings": {"title": "The full collection", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 6, "enabled": True,
                "settings": {
                    "title": "Lace, texture, and a fit that lasts",
                    "content": "Every unit is hand-selected for softness and density, then prepared for a natural hairline and comfortable wear. Tell us the look you want and we will match the texture, length and lace to it.",
                    "image": "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?auto=format&fit=crop&q=80&w=800",
                },
            },
            {
                "type": StorefrontSection.SectionType.FOOTER,
                "order": 9, "enabled": True,
                "settings": {
                    "tagline": "Human-hair wigs and bundles, styled and fitted with care.",
                    "links": [
                        {"label": "Home", "url": "/"},
                        {"label": "Shop", "url": "/shop"},
                        {"label": "About", "url": "/about"},
                    ],
                },
            },
        ]

    elif business_type == "skincare":
        # Skincare is a routine, not a bargain bin. The copy and section order
        # lead with trust and a simple daily edit before the full catalogue.
        return [
            {
                "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
                "order": 1, "enabled": True,
                "settings": {
                    "text": "Clinically inspired daily care · Free delivery over 25,000 XAF",
                    "bg_color": "#3f6654", "text_color": "#ffffff",
                },
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "A calmer, clearer routine starts here",
                    "subtitle": "Gentle, effective skincare built around your skin barrier — cleansers, serums and moisturisers that earn their place on the shelf.",
                    "button_text": "Build your routine",
                    "image": "https://images.unsplash.com/photo-1556228578-0d85b1a4d571?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.CATEGORIES,
                "order": 3, "enabled": True,
                "settings": {"title": "Shop by skin concern", "show_all": True},
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 4, "enabled": True,
                "settings": {
                    "title": "Formulated with purpose",
                    "content": "We keep routines simple and ingredients purposeful. Each product is chosen for a clear role — cleanse, treat, hydrate, protect — and for skin that deserves to be treated gently.",
                    "image": "https://images.unsplash.com/photo-1556228578-0d85b1a4d571?auto=format&fit=crop&q=80&w=800",
                },
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 5, "enabled": True,
                "settings": {"title": "The daily edit"},
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 6, "enabled": True,
                "settings": {"title": "All skincare", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.PROMO_BANNER,
                "order": 7, "enabled": True,
                "settings": {
                    "title": "Not sure where to start?",
                    "subtitle": "Tell us your skin type and concerns and we will suggest a simple routine that fits your day.",
                    "button_text": "Find my routine",
                    "button_url": "/shop",
                    "image": "",
                },
            },
            {
                "type": StorefrontSection.SectionType.NEWSLETTER,
                "order": 8, "enabled": True,
                "settings": {
                    "title": "Skin notes, once a month",
                    "subtitle": "New formulas, routine tips and subscriber-only offers. No noise.",
                    "placeholder": "Enter your email",
                    "button_text": "Subscribe",
                },
            },
            footer,
        ]

    elif business_type == "accessories":
        # Accessories complete an outfit, so the layout leans editorial:
        # collection tiles up front and finishing-piece imagery throughout.
        return [
            {
                "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
                "order": 1, "enabled": True,
                "settings": {
                    "text": "Complimentary gift wrapping on orders over 25,000 XAF",
                    "bg_color": "#6d2f4f", "text_color": "#ffffff",
                },
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "The finishing touch",
                    "subtitle": "Jewellery, bags, watches and eyewear chosen to complete the look — timeless pieces, delivered nationwide.",
                    "button_text": "Shop accessories",
                    "image": "https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.CATEGORIES,
                "order": 3, "enabled": True,
                "settings": {"title": "Browse the collection", "show_all": True},
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 4, "enabled": True,
                "settings": {"title": "Statement pieces"},
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 5, "enabled": True,
                "settings": {"title": "The collection", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.PROMO_BANNER,
                "order": 6, "enabled": True,
                "settings": {
                    "title": "Gift-ready, always",
                    "subtitle": "Every order arrives in signature packaging. Add a handwritten note at checkout.",
                    "button_text": "Find a gift",
                    "button_url": "/shop",
                    "image": "",
                },
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 7, "enabled": True,
                "settings": {
                    "title": "Made to be worn, kept and handed down",
                    "content": "We look for clean lines, considered materials and hardware that holds up. The result is a small, intentional collection that works with what you already own.",
                    "image": "https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&q=80&w=800",
                },
            },
            {
                "type": StorefrontSection.SectionType.FOOTER,
                "order": 9, "enabled": True,
                "settings": {
                    "tagline": "Considered accessories for every look.",
                    "links": [
                        {"label": "Home", "url": "/"},
                        {"label": "Shop", "url": "/shop"},
                        {"label": "About", "url": "/about"},
                    ],
                },
            },
        ]

    elif business_type == "home":
        # Home & Living is browsed by room and mood, not by size or brand.
        # The copy leads with calm, tactile living and lets the categories
        # do the wayfinding.
        return [
            {
                "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
                "order": 1, "enabled": True,
                "settings": {
                    "text": "Thoughtful pieces for every room · Free delivery over 50,000 XAF",
                    "bg_color": "#3f5148", "text_color": "#ffffff",
                },
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "A home that feels like yours",
                    "subtitle": "Furniture, textiles and small objects chosen for calm, character and everyday living.",
                    "button_text": "Shop home & living",
                    "image": "https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.CATEGORIES,
                "order": 3, "enabled": True,
                "settings": {"title": "Shop by room", "show_all": True},
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 4, "enabled": True,
                "settings": {"title": "Pieces we love"},
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 5, "enabled": True,
                "settings": {"title": "All home & living", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.PROMO_BANNER,
                "order": 6, "enabled": True,
                "settings": {
                    "title": "Made for slow living",
                    "subtitle": "Natural materials, quiet forms and pieces that settle into your home over time.",
                    "button_text": "Explore the edit",
                    "button_url": "/shop",
                    "image": "",
                },
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 7, "enabled": True,
                "settings": {
                    "title": "Considered for everyday living",
                    "content": "We choose pieces that earn their place — honest materials, comfortable proportions and finishes that look better with use. Everything is selected to live well together, room by room.",
                    "image": "https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&q=80&w=800",
                },
            },
            {
                "type": StorefrontSection.SectionType.NEWSLETTER,
                "order": 8, "enabled": True,
                "settings": {
                    "title": "Notes from the house",
                    "subtitle": "New arrivals, styling ideas and subscriber-only pieces, once a month.",
                    "placeholder": "Enter your email",
                    "button_text": "Subscribe",
                },
            },
            footer,
        ]

    elif business_type == "crafts":
        # Handmade goods sell on the maker and the material. Lead with the
        # human story, then a curated edit before the full catalogue.
        return [
            {
                "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
                "order": 1, "enabled": True,
                "settings": {
                    "text": "Handmade in Cameroon · One-of-a-kind pieces, made with care",
                    "bg_color": "#92400e", "text_color": "#ffffff",
                },
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "Made by hand, kept for years",
                    "subtitle": "Artisan-crafted pieces shaped by local makers — woven, carved, painted and finished one at a time.",
                    "button_text": "Shop handmade",
                    "image": "https://images.unsplash.com/photo-1452860606245-08befc0ff44b?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.CATEGORIES,
                "order": 3, "enabled": True,
                "settings": {"title": "Browse by craft", "show_all": True},
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 4, "enabled": True,
                "settings": {
                    "title": "Every piece has a maker",
                    "content": "We work directly with independent artisans who shape each piece by hand. Small variations in colour, grain and finish are part of the craft — no two pieces are exactly alike.",
                    "image": "https://images.unsplash.com/photo-1528459105426-b9548367069b?auto=format&fit=crop&q=80&w=800",
                },
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 5, "enabled": True,
                "settings": {"title": "Artisan picks"},
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 6, "enabled": True,
                "settings": {"title": "All handmade pieces", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.PROMO_BANNER,
                "order": 7, "enabled": True,
                "settings": {
                    "title": "Made to order, made to last",
                    "subtitle": "Commission a piece in your colours or size — talk to the maker directly.",
                    "button_text": "Start a custom order",
                    "button_url": "/shop",
                    "image": "",
                },
            },
            footer,
        ]

    elif business_type == "perfume":
        # Fragrance is a luxury purchase: the campaign image sets the mood,
        # family tiles help the shopper find their scent and the product
        # rails keep the page moving like a maison storefront.
        return [
            {
                "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
                "order": 1, "enabled": True,
                "settings": {
                    "text": "Complimentary delivery on orders over 50,000 XAF · Discover your signature scent",
                    "bg_color": "#a40001", "text_color": "#ffffff",
                },
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "The art of fine fragrance",
                    "subtitle": "Rare extraits, eaux de parfum and home scents composed for lasting impressions.",
                    "button_text": "Shop the collection",
                    "image": "https://images.unsplash.com/photo-1541643600914-78b084683601?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.CATEGORIES,
                "order": 3, "enabled": True,
                "settings": {"title": "Shop by fragrance family", "show_all": True},
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 4, "enabled": True,
                "settings": {"title": "Signature scents"},
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 5, "enabled": True,
                "settings": {"title": "The collection", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.PROMO_BANNER,
                "order": 6, "enabled": True,
                "settings": {
                    "title": "Find your signature",
                    "subtitle": "Layer a floral extrait with a warm woody base, or let one note speak on its own.",
                    "button_text": "Explore the wardrobe",
                    "button_url": "/shop",
                    "image": "",
                },
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 7, "enabled": True,
                "settings": {
                    "title": "Composed with intention",
                    "content": "Each fragrance is built slowly around a clear idea, with generous concentrations and ingredients chosen to unfold over hours rather than minutes. Made to be worn, remembered and returned to.",
                    "image": "https://images.unsplash.com/photo-1594035910387-fea47794261f?auto=format&fit=crop&q=80&w=800",
                },
            },
            footer,
        ]

    elif business_type == "food":
        # A takeaway is not a shop with different photographs. The menu
        # layout renders these as a sticky tab strip over a price list, so
        # the categories row has to come before the catalogue for the tabs
        # to be above what they filter, and ``show_sidebar`` is meaningless
        # here — the tabs *are* the filter.
        #
        # The footer carries the three things a food storefront is asked for
        # and the generic one has nowhere to put: when you are open, where
        # you are, and how far you deliver. They are placeholders to edit;
        # the layout renders no hours column at all once the list is empty,
        # so clearing them says nothing rather than something untrue.
        return [
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 1, "enabled": True,
                "settings": {
                    "title": "Cooked fresh, served fast",
                    "subtitle": "Today's menu, made to order, ready for pickup or delivery.",
                    "button_text": "See today's menu",
                    "image": "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 2, "enabled": True,
                "settings": {"title": "Today's Specials"},
            },
            {
                "type": StorefrontSection.SectionType.CATEGORIES,
                "order": 3, "enabled": True,
                "settings": {"title": "The Menu", "show_all": True},
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 4, "enabled": True,
                "settings": {"title": "Full Menu", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 5, "enabled": True,
                "settings": {
                    "title": "From our kitchen",
                    "content": "We cook in small batches from produce bought that morning, which is why the menu changes and why nothing sits under a lamp. Order ahead and it goes on when you arrive.",
                    "image": "https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&q=80&w=800",
                },
            },
            {
                "type": StorefrontSection.SectionType.FOOTER,
                "order": 9, "enabled": True,
                "settings": {
                    "tagline": "Cooked to order, served hot, every day of the week.",
                    "links": [
                        {"label": "Full menu", "url": "/shop"},
                        {"label": "Today's specials", "url": "/shop"},
                        {"label": "From our kitchen", "url": "/about"},
                    ],
                    "hours": [
                        {"label": "Mon – Thu", "value": "11:00 – 22:00"},
                        {"label": "Fri – Sat", "value": "11:00 – 23:30"},
                        {"label": "Sunday", "value": "12:00 – 21:00"},
                    ],
                    "address": "123 Market Street\nDouala, Cameroon",
                    "note": "Delivery within 5 km · Pickup ready in 20 minutes",
                },
            },
        ]

    elif business_type == "electronics":
        return [
            {
                "type": StorefrontSection.SectionType.PROMO_BANNER,
                "order": 1, "enabled": True,
                "settings": {
                    "title": "New Tech Drops",
                    "subtitle": "Get the latest gadgets before they sell out.",
                    "button_text": "Shop Tech",
                    "button_url": "/shop",
                    "image": "https://images.unsplash.com/photo-1550009158-9ebf6d1736eb?auto=format&fit=crop&q=80&w=2000",
                },
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "Next-Gen Electronics",
                    "subtitle": "Upgrade your lifestyle with our premium selection of devices.",
                    "button_text": "Explore Devices",
                    "image": "https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 3, "enabled": True,
                "settings": {"title": "Top Rated Gadgets"},
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 4, "enabled": True,
                "settings": {"title": "All Products", "show_sidebar": True},
            },
            footer
        ]

    elif business_type == "digital":
        # No shipping, no stock, no photography to speak of — the page has to
        # sell on words and structure, so the promo strip carries the offer
        # and About explains delivery.
        return [
            {
                "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
                "order": 1, "enabled": True,
                "settings": {
                    "text": "Instant download · Free lifetime updates on every purchase",
                    "bg_color": "#4f46e5", "text_color": "#ffffff",
                },
            },
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "Templates and courses that ship today",
                    "subtitle": "Buy once, download instantly, keep it forever. No subscriptions, no waiting.",
                    "button_text": "Browse the library",
                    "image": "",
                    "overlay": False,
                },
            },
            {
                "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
                "order": 3, "enabled": True,
                "settings": {"title": "Most downloaded"},
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 4, "enabled": True,
                "settings": {
                    "title": "How it works",
                    "content": "Pick what you need and pay. Your download link arrives by email straight away, and stays in your account for good. Every file comes with a plain-language guide, and updates are free.",
                    "image": "",
                },
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 5, "enabled": True,
                "settings": {"title": "The full library", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.NEWSLETTER,
                "order": 6, "enabled": True,
                "settings": {
                    "title": "Hear about new releases",
                    "subtitle": "One email when something new lands. Nothing else.",
                    "placeholder": "your@email.com",
                    "button_text": "Keep me posted",
                },
            },
            footer
        ]

    elif business_type == "services":
        # Nobody adds a consultation to a basket the way they add a shirt.
        # The page leads with credibility and ends with a way to get in touch.
        return [
            {
                "type": StorefrontSection.SectionType.HERO,
                "order": 1, "enabled": True,
                "settings": {
                    "title": "Work with people who turn up",
                    "subtitle": "Clear quotes, fixed timelines, and someone who answers the phone.",
                    "button_text": "See what we do",
                    "image": "https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&q=80&w=2000",
                    "overlay": True,
                },
            },
            {
                "type": StorefrontSection.SectionType.ABOUT,
                "order": 2, "enabled": True,
                "settings": {
                    "title": "How we work",
                    "content": "We start with a conversation, not a contract. You get a written quote with the scope and the price on it, and we do not begin until you are happy with both.",
                    "image": "https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&q=80&w=800",
                },
            },
            {
                "type": StorefrontSection.SectionType.CATALOG,
                "order": 3, "enabled": True,
                "settings": {"title": "What we offer", "show_sidebar": False},
            },
            {
                "type": StorefrontSection.SectionType.PROMO_BANNER,
                "order": 4, "enabled": True,
                "settings": {
                    "title": "Not sure what you need?",
                    "subtitle": "Tell us the problem and we will tell you what it takes to fix it.",
                    "button_text": "Ask us",
                    # Anchors at the enquiry form below rather than a /contact
                    # page that does not exist on a storefront.
                    "button_url": "#enquiry",
                    "image": "",
                },
            },
            {
                # The whole point of a service site: a quote request. The
                # section reads its title and fields from the store's
                # ServiceForm, so the copy here is only a fallback.
                "type": StorefrontSection.SectionType.CONTACT_FORM,
                "order": 5, "enabled": True,
                "settings": {
                    "title": "Tell us about the job",
                    "subtitle": "The more you tell us, the more accurate the quote.",
                },
            },
            footer
        ]

    # Default / Retail
    return [
        {
            "type": StorefrontSection.SectionType.ANNOUNCEMENT_BAR,
            "order": 1, "enabled": True,
            "settings": {"text": "🎉 Free shipping on orders over 25,000 XAF!", "bg_color": "#a855f7", "text_color": "#ffffff"},
        },
        {
            "type": StorefrontSection.SectionType.HERO,
            "order": 2, "enabled": True,
            "settings": {
                "title": "Welcome to Our Store",
                "subtitle": "Discover premium products, curated collections, and exclusive deals.",
                "button_text": "Shop Now",
                "image": "https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&q=80&w=2000",
                "overlay": True,
            },
        },
        {
            "type": StorefrontSection.SectionType.CATEGORIES,
            "order": 3, "enabled": True,
            "settings": {"title": "Browse by Category", "show_all": True},
        },
        {
            "type": StorefrontSection.SectionType.FEATURED_PRODUCTS,
            "order": 4, "enabled": True,
            "settings": {"title": "Featured Products"},
        },
        {
            "type": StorefrontSection.SectionType.CATALOG,
            "order": 5, "enabled": True,
            "settings": {"title": "Our Collection", "show_sidebar": True},
        },
        {
            "type": StorefrontSection.SectionType.PROMO_BANNER,
            "order": 6, "enabled": True,
            "settings": {
                "title": "Special Offer",
                "subtitle": "Up to 40% off selected items this week only.",
                "button_text": "Grab the Deal",
                "button_url": "/shop",
                "image": "",
            },
        },
        {
            "type": StorefrontSection.SectionType.ABOUT,
            "order": 7, "enabled": True,
            "settings": {
                "title": "Our Story",
                "content": "We believe in high-quality products and exceptional customer service.",
                "image": "",
            },
        },
        {
            "type": StorefrontSection.SectionType.NEWSLETTER,
            "order": 8, "enabled": True,
            "settings": {"title": "Stay in the Loop", "subtitle": "Get new arrivals and exclusive deals in your inbox.", "placeholder": "Enter your email", "button_text": "Subscribe"},
        },
        footer
    ]

def get_base_config(business_type: str) -> dict:
    """The starting design for a category.

    Each category gets its own ``layout`` — the page structure — as well as
    its own palette and type. Without the layout key these presets only ever
    recoloured one fixed page: a takeaway and a boutique differed by hue and
    nothing else. See ``StorefrontConfig.Layout``.

    ``heading_font`` is set explicitly everywhere. It used to be omitted, so
    every category inherited the model default (Outfit) no matter which body
    face was chosen, and the pairings the wizard offers had no counterpart
    here.
    """

    if business_type == "fashion":
        # Deep oxblood on warm cream, editorial serif headings and sans body.
        return {
            "primary_color": "#5b2333",
            "secondary_color": "#ece2d9",
            "accent_color": "#49192f",
            "background_color": "#f7f2ec",
            "text_color": "#1c1517",
            "font": StorefrontConfig.Font.RED_HAT_TEXT,
            "heading_font": StorefrontConfig.Font.NEWSREADER,
            "button_style": StorefrontConfig.ButtonStyle.SQUARE,
            "product_card_style": StorefrontConfig.ProductCardStyle.LARGE,
            "layout": StorefrontConfig.Layout.RUNWAY,
        }

    elif business_type == "beauty":
        return {
            "primary_color": "#be185d",
            "secondary_color": "#fdf2f8",
            "accent_color": "#ec4899",
            "background_color": "#fffbfc",
            "text_color": "#111827",
            "font": StorefrontConfig.Font.LATO,
            "heading_font": StorefrontConfig.Font.RALEWAY,
            "button_style": StorefrontConfig.ButtonStyle.PILL,
            "product_card_style": StorefrontConfig.ProductCardStyle.COMPACT,
            "layout": StorefrontConfig.Layout.BOUTIQUE,
        }

    elif business_type == "wigs":
        # Espresso + champagne neutrals, serif-led editorial lookbook.
        return {
            "primary_color": "#6b3f2a",
            "secondary_color": "#f8efe6",
            "accent_color": "#8b5a3c",
            "background_color": "#fffaf5",
            "text_color": "#1c120c",
            "font": StorefrontConfig.Font.LATO,
            "heading_font": StorefrontConfig.Font.RALEWAY,
            "button_style": StorefrontConfig.ButtonStyle.SQUARE,
            "product_card_style": StorefrontConfig.ProductCardStyle.LARGE,
            "layout": StorefrontConfig.Layout.WIGS,
        }

    elif business_type == "skincare":
        # Sage and bone, friendly clean sans, soft cards.
        return {
            "primary_color": "#3f6654",
            "secondary_color": "#eef5f0",
            "accent_color": "#2f5142",
            "background_color": "#fbfdfb",
            "text_color": "#10201a",
            "font": StorefrontConfig.Font.INTER,
            "heading_font": StorefrontConfig.Font.OUTFIT,
            "button_style": StorefrontConfig.ButtonStyle.ROUNDED,
            "product_card_style": StorefrontConfig.ProductCardStyle.STANDARD,
            "layout": StorefrontConfig.Layout.SKINCARE,
        }

    elif business_type == "accessories":
        # Deep plum, pill buttons and compact cards for collectible pieces.
        return {
            "primary_color": "#6d2f4f",
            "secondary_color": "#faf0f5",
            "accent_color": "#8a3d63",
            "background_color": "#fffbfd",
            "text_color": "#1b0f16",
            "font": StorefrontConfig.Font.LATO,
            "heading_font": StorefrontConfig.Font.RALEWAY,
            "button_style": StorefrontConfig.ButtonStyle.PILL,
            "product_card_style": StorefrontConfig.ProductCardStyle.COMPACT,
            "layout": StorefrontConfig.Layout.ACCESSORIES,
        }

    elif business_type == "food":
        # Terracotta, Poppins & Inter, Soft — the same three the blueprint
        # wizard pre-selects for this category (``blueprint.CATEGORIES``).
        # They disagreed before: onboarding gave a lighter accent than the
        # primary and compact cards, so a food shop looked different
        # depending on whether the merchant ran the wizard or skipped it.
        return {
            "primary_color": "#c2410c",
            "secondary_color": "#fff7ed",
            "accent_color": "#9a3412",
            "background_color": "#fffdf9",
            "text_color": "#1c1310",
            "font": StorefrontConfig.Font.INTER,
            "heading_font": StorefrontConfig.Font.POPPINS,
            "button_style": StorefrontConfig.ButtonStyle.ROUNDED,
            "product_card_style": StorefrontConfig.ProductCardStyle.STANDARD,
            "layout": StorefrontConfig.Layout.MENU,
        }

    elif business_type == "electronics":
        return {
            "primary_color": "#3b82f6",
            "secondary_color": "#1e293b",
            "accent_color": "#60a5fa",
            "background_color": "#0f172a",
            "text_color": "#f8fafc",
            "font": StorefrontConfig.Font.INTER,
            "heading_font": StorefrontConfig.Font.INTER,
            "button_style": StorefrontConfig.ButtonStyle.SQUARE,
            "product_card_style": StorefrontConfig.ProductCardStyle.COMPACT,
            "layout": StorefrontConfig.Layout.TECHGRID,
        }

    elif business_type == "digital":
        return {
            "primary_color": "#4f46e5",
            "secondary_color": "#eef2ff",
            "accent_color": "#7c3aed",
            "background_color": "#ffffff",
            "text_color": "#111827",
            "font": StorefrontConfig.Font.INTER,
            "heading_font": StorefrontConfig.Font.OUTFIT,
            "button_style": StorefrontConfig.ButtonStyle.ROUNDED,
            "product_card_style": StorefrontConfig.ProductCardStyle.STANDARD,
            "layout": StorefrontConfig.Layout.DIGITAL,
        }

    elif business_type == "home":
        # Quiet forest greens, soft corners and a readable pairing.
        return {
            "primary_color": "#15803d",
            "secondary_color": "#f0fdf4",
            "accent_color": "#166534",
            "background_color": "#ffffff",
            "text_color": "#0c1410",
            "font": StorefrontConfig.Font.NUNITO,
            "heading_font": StorefrontConfig.Font.OUTFIT,
            "button_style": StorefrontConfig.ButtonStyle.ROUNDED,
            "product_card_style": StorefrontConfig.ProductCardStyle.STANDARD,
            "layout": StorefrontConfig.Layout.HOME,
        }

    elif business_type == "crafts":
        # Warm saffron and cream, generous corners for artisan goods.
        return {
            "primary_color": "#b45309",
            "secondary_color": "#fffbeb",
            "accent_color": "#92400e",
            "background_color": "#fffdf7",
            "text_color": "#1a1408",
            "font": StorefrontConfig.Font.INTER,
            "heading_font": StorefrontConfig.Font.POPPINS,
            "button_style": StorefrontConfig.ButtonStyle.ROUNDED,
            "product_card_style": StorefrontConfig.ProductCardStyle.STANDARD,
            "layout": StorefrontConfig.Layout.CRAFTS,
        }

    elif business_type == "perfume":
        # White and deep red, editorial type, sharp corners — luxury fragrance.
        return {
            "primary_color": "#a40001",
            "secondary_color": "#fdf2f2",
            "accent_color": "#7f0001",
            "background_color": "#ffffff",
            "text_color": "#1a0a0a",
            "font": StorefrontConfig.Font.LATO,
            "heading_font": StorefrontConfig.Font.RALEWAY,
            "button_style": StorefrontConfig.ButtonStyle.SQUARE,
            "product_card_style": StorefrontConfig.ProductCardStyle.STANDARD,
            "layout": StorefrontConfig.Layout.PERFUME,
        }

    elif business_type == "services":
        return {
            "primary_color": "#0f766e",
            "secondary_color": "#f0fdfa",
            "accent_color": "#0d9488",
            "background_color": "#ffffff",
            "text_color": "#0f1117",
            "font": StorefrontConfig.Font.NUNITO,
            "heading_font": StorefrontConfig.Font.OUTFIT,
            "button_style": StorefrontConfig.ButtonStyle.ROUNDED,
            "product_card_style": StorefrontConfig.ProductCardStyle.STANDARD,
            "layout": StorefrontConfig.Layout.SERVICE,
        }

    # Default / Retail
    return {
        "primary_color": "#a855f7",
        "secondary_color": "#faf5ff",
        "accent_color": "#7e22ce",
        "background_color": "#ffffff",
        "text_color": "#0f1117",
        "font": StorefrontConfig.Font.INTER,
        "heading_font": StorefrontConfig.Font.OUTFIT,
        "button_style": StorefrontConfig.ButtonStyle.ROUNDED,
        "product_card_style": StorefrontConfig.ProductCardStyle.STANDARD,
        "layout": StorefrontConfig.Layout.CLASSIC,
    }
