package com.dang.dopadam.ui

import com.dang.dopadam.ui.dam.crackPattern
import com.dang.dopadam.ui.dam.stoneLayout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StonesTest {
    @Test
    fun `stones fill the wall without gaps, joints are staggered`() {
        val stones = stoneLayout(9, 4)
        assertEquals(1.0, stones.sumOf { (it.w * it.h).toDouble() }, 1e-3)
        val courses = stones.groupBy { it.course }
        for ((c, row) in courses) {
            assertEquals("course $c", 1f, row.last().x + row.last().w, 1e-4f)
            row.zipWithNext { a, b -> assertEquals(a.x + a.w, b.x, 1e-4f) }
            val above = courses[c - 1] ?: continue
            val joints = above.drop(1).map { it.x }
            assertTrue("course $c", row.drop(1).none { s -> joints.any { kotlin.math.abs(it - s.x) < 0.005f } })
        }
        assertEquals(stones, stoneLayout(9, 4))
    }

    @Test
    fun `every crack is open at full damage and none before it starts`() {
        val cracks = crackPattern()
        assertTrue(cracks.size > 20)
        assertTrue(cracks.all { it.from in 0f..1f && it.to in it.from..1f && it.to > it.from })
        assertTrue(cracks.any { it.from == 0f })
    }
}
