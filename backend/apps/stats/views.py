"""Owner-only launch stats API.

These metrics cover the whole platform (user counts, every merchant's
storefronts) and are consumed by the operator dashboard at /stats. Anonymous
callers and ordinary accounts are refused.
"""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db.models import Count
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.accounts.access import IsPlatformOwner
from apps.stores.models import Store

User = get_user_model()

#: Upper bound for the storefronts table so a crafted query cannot ask for an
#: unbounded scan of every store on the platform.
MAX_STOREFRONT_LIMIT = 100


@api_view(['GET'])
@permission_classes([IsPlatformOwner])
def live_stats(request):
    """
    GET /api/v1/stats/live/
    Real-time stats: user count, storefront count, growth metrics.
    """
    now = timezone.now()
    hour_ago = now - timedelta(hours=1)

    total_users = User.objects.count()
    users_this_hour = User.objects.filter(date_joined__gte=hour_ago).count()

    total_storefronts = Store.objects.count()
    storefronts_this_hour = Store.objects.filter(created_at__gte=hour_ago).count()

    # Paid plan users (non-free tier merchants)
    from apps.merchants.models import Merchant
    paid_users = Merchant.objects.exclude(tier="free").count()

    return Response({
        "timestamp": now.isoformat(),
        "users": {
            "total": total_users,
            "this_hour": users_this_hour,
        },
        "storefronts": {
            "total": total_storefronts,
            "this_hour": storefronts_this_hour,
        },
        "paid_users": paid_users,
    })


@api_view(['GET'])
@permission_classes([IsPlatformOwner])
def latest_storefronts(request):
    """
    GET /api/v1/stats/storefronts/
    Latest created storefronts for the owner dashboard table.
    """
    try:
        limit = int(request.query_params.get('limit', 10))
    except (TypeError, ValueError):
        limit = 10
    limit = max(1, min(limit, MAX_STOREFRONT_LIMIT))
    storefronts = (
        Store.objects.select_related('merchant')
        .annotate(product_count=Count('products'))
        .order_by('-created_at')[:limit]
    )

    data = [
        {
            "id": str(s.id),
            "name": s.name,
            "subdomain": s.slug,
            "url": s.storefront_url,
            "merchant": s.merchant.business_name,
            "created_at": s.created_at.isoformat(),
            "product_count": s.product_count,
        }
        for s in storefronts
    ]

    return Response({"storefronts": data})
