package com.guru.teeth3d.repository;

import com.guru.teeth3d.model.ScanFile;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ScanFileRepository extends JpaRepository<ScanFile, Long> {

	/** Newest uploads first, for the gallery. */
	List<ScanFile> findAllByOrderByUploadedAtDesc();
}
