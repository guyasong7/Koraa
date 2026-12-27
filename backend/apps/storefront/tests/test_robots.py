"""Storefront robots.txt generation."""

from apps.storefront.views import (
    _AI_AGENTS,
    _CONTENT_SIGNAL,
    _SEARCH_ONLY_CONTENT_SIGNAL,
    _robots_txt,
)
from apps.stores.models import Store


def make_store(*, status=Store.Status.PUBLISHED, **site_settings):
    return Store(
        name="Test Shop",
        slug="test-shop",
        status=status,
        site_settings=site_settings,
    )


def test_allow_all_invites_ai_agents_to_public_pages():
    text = _robots_txt(make_store(crawlers="allow_all"), None)

    for agent in ("GPTBot", "OAI-SearchBot", "ClaudeBot", "PerplexityBot"):
        assert (
            f"User-agent: {agent}\n"
            f"Content-Signal: {_CONTENT_SIGNAL}\n"
            "Allow: /\n"
            "Disallow: /checkout\n"
            "Disallow: /cart"
        ) in text

    assert (
        f"User-agent: *\n"
        f"Content-Signal: {_CONTENT_SIGNAL}\n"
        "Allow: /\n"
        "Disallow: /checkout\n"
        "Disallow: /cart"
    ) in text
    assert text.index("User-agent: *\n") < text.index("# AI Crawlers")
    assert "Sitemap: http://test-shop.localhost:3000/sitemap.xml" in text


def test_blocked_ai_agent_is_disallowed_and_not_also_allowed():
    text = _robots_txt(
        make_store(crawlers="allow_all", blocked_agents=["GPTBot"]), None
    )

    assert text.count("User-agent: GPTBot") == 1
    assert "User-agent: GPTBot\nDisallow: /" in text
    assert "User-agent: GPTBot\nAllow: /" not in text
    assert f"User-agent: ClaudeBot\nContent-Signal: {_CONTENT_SIGNAL}\nAllow: /\n" in text


def test_search_only_does_not_add_ai_allow_groups():
    text = _robots_txt(make_store(crawlers="search_only"), None)

    for agent in _AI_AGENTS:
        assert f"User-agent: {agent}\n" not in text
    assert (
        f"User-agent: Googlebot\n"
        f"Content-Signal: {_SEARCH_ONLY_CONTENT_SIGNAL}\n"
        "Allow: /\n"
    ) in text
    assert "User-agent: *\nDisallow: /\n" in text
    assert "# AI Crawlers" not in text


def test_block_all_allows_nothing():
    text = _robots_txt(make_store(crawlers="block_all"), None)

    assert "Allow:" not in text
    assert "User-agent: *\nDisallow: /\n" in text


def test_unpublished_and_non_public_shops_are_disallowed_outright():
    for store in (
        make_store(status=Store.Status.DRAFT, crawlers="allow_all"),
        make_store(crawlers="allow_all", availability="private"),
        make_store(crawlers="allow_all", availability="password"),
    ):
        text = _robots_txt(store, None)
        assert "User-agent: *\nDisallow: /\n" in text
        assert "Allow:" not in text


def test_crawl_delay_applies_to_ai_and_wildcard_groups():
    text = _robots_txt(
        make_store(crawlers="allow_all", crawl_delay=7), None
    )

    assert (
        f"User-agent: GPTBot\n"
        f"Content-Signal: {_CONTENT_SIGNAL}\n"
        "Allow: /\n"
        "Disallow: /checkout\n"
        "Disallow: /cart\n"
        "Crawl-delay: 7"
    ) in text
    assert (
        f"User-agent: *\n"
        f"Content-Signal: {_CONTENT_SIGNAL}\n"
        "Allow: /\n"
        "Disallow: /checkout\n"
        "Disallow: /cart\n"
        "Crawl-delay: 7"
    ) in text


def test_custom_rules_are_appended_after_generated_groups():
    text = _robots_txt(
        make_store(
            crawlers="allow_all",
            custom_robots="User-agent: FooBot\nDisallow: /foo",
        ),
        None,
    )

    assert "User-agent: FooBot\nDisallow: /foo" in text
    assert text.index("# Added by the merchant") > text.index("User-agent: *\n")
    assert "Sitemap:" in text[text.index("# Added by the merchant") :]
