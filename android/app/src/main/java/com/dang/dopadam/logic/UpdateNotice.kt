package com.dang.dopadam.logic

/** Whether to announce a newer release: newer than this build, downloadable and not put off with "Để sau". */
fun showUpdate(latestCode: Int, latestUrl: String, currentCode: Int, dismissedCode: Long): Boolean =
    latestCode > currentCode && latestUrl.isNotEmpty() && latestCode > dismissedCode
