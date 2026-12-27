package com.dang.dopadam.logic

/** A well-known site that can be added with one tap; some answer to more than one domain. */
data class CommonSite(val name: String, val domains: List<String>)

private fun site(name: String, vararg domains: String) = CommonSite(name, domains.toList())

/** The first [DEFAULT_SITE_COUNT] are guarded from the start. */
val COMMON_SITES = listOf(
    site("YouTube", "youtube.com"),
    site("Facebook", "facebook.com"),
    site("TikTok", "tiktok.com"),
    site("Instagram", "instagram.com"),
    site("Threads", "threads.com", "threads.net"),
    site("X", "x.com", "twitter.com"),
    site("Reddit", "reddit.com"),
    site("Netflix", "netflix.com"),
    site("Twitch", "twitch.tv"),
    site("Pinterest", "pinterest.com"),
    site("Bilibili", "bilibili.tv", "bilibili.com"),
    site("Shopee", "shopee.vn"),
    site("Lazada", "lazada.vn"),
    site("Webtoon", "webtoons.com"),
)

/** Guarded domains as the user thinks of them: x.com and twitter.com are one site. Unknown domains stand for themselves. */
fun groupSites(domains: List<String>): List<CommonSite> =
    domains.groupBy { d -> COMMON_SITES.firstOrNull { d in it.domains }?.name ?: d }.map { (name, list) -> CommonSite(name, list) }

private const val DEFAULT_SITE_COUNT = 7

val DEFAULT_SITE_DOMAINS: List<String> = COMMON_SITES.take(DEFAULT_SITE_COUNT).flatMap { it.domains }
