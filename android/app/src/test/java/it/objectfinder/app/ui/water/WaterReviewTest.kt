package it.objectfinder.app.ui.water

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WaterReviewTest {
    @Test fun `accepts italian decimal and valid inclusive period`() {
        val result = reviewedValue("unit", "cold", "2024-01-01", "2024-12-31", "12,345")!!
        assertEquals(12.345, result.amount, 0.00001)
    }

    @Test fun `rejects invalid or reversed dates, missing unit and ambiguous amount`() {
        assertNull(reviewedValue("unit", "cold", "2024-02-30", "2024-12-31", "12"))
        assertNull(reviewedValue("unit", "cold", "2025-01-01", "2024-12-31", "12"))
        assertNull(reviewedValue("", "cold", "2024-01-01", "2024-12-31", "12"))
        assertNull(reviewedValue("unit", "cold", "2024-01-01", "2024-12-31", "1.234,50"))
    }
}
