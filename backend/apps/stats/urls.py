"""Stats API routes."""
from django.urls import path
from . import views

urlpatterns = [
    path("live/", views.live_stats, name="live_stats"),
    path("storefronts/", views.latest_storefronts, name="latest_storefronts"),
]
